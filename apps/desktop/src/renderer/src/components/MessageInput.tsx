import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
  type Ref,
} from 'react';
import {
  copyRange,
  dropPrefix,
  eraseRange,
  insertAt,
  readMarkup,
  removeRange,
  settle,
  toPieces,
  type Edit,
} from './messageMarkup';

/** Steps Ctrl+Z can go back. */
const UNDO_MAX = 200;

/** Cuts to `max` without leaving half an emoji. */
const cut = (text: string, max: number) =>
  text.slice(0, Math.max(0, max)).replace(/[\uD800-\uDBFF]$/, '');

export interface MessageInputHandle {
  focus(): void;
  /** Inserts at the cursor (also when the box is not focused). False when not all of it fitted. */
  insert(text: string): boolean;
}

interface Props {
  ref?: Ref<MessageInputHandle>;
  /** Markdown. */
  value: string;
  maxLength: number;
  onChange(value: string): void;
  onKeyDown?(event: KeyboardEvent<HTMLDivElement>): void;
  onPaste?(event: ClipboardEvent<HTMLDivElement>): void;
  'aria-label': string;
  placeholder: string;
  disabled?: boolean;
  className?: string;
}

interface Model {
  text: string;
  /** The selection in the text; the same twice for a cursor. */
  start: number;
  end: number;
}

/** The offset in the text of a place in the box. Hidden signs count, they are in the page too. */
function offsetOf(root: Node, node: Node, offset: number): number {
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEnd(node, offset);
  return range.cloneContents().textContent.length;
}

/**
 * The message box: writes Markdown and shows it formatted at once, so `**word**` is a bold word
 * and `- ` a bullet. The text itself stays Markdown (that is what is sent). The browser reports
 * each change before it happens; the change is made in the text and the box is drawn from it.
 */
export function MessageInput({
  ref,
  value,
  maxLength,
  onChange,
  onKeyDown,
  onPaste,
  placeholder,
  disabled = false,
  className = '',
  'aria-label': label,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const model = useRef<Model>({ text: '', start: 0, end: 0 });
  /** Where the page's cursor was put for the model's one (beside a hidden sign they differ). */
  const placed = useRef<{ start: number; end: number } | null>(null);
  const undo = useRef<Model[]>([]);
  const redo = useRef<Model[]>([]);
  /** The last change was a typed letter: the next one belongs to the same undo step. */
  const typing = useRef(false);

  const draw = () => {
    const el = box.current;
    if (!el) return;
    const { text } = model.current;
    const nodes: Node[] = toPieces(text).map((piece) => {
      const words = document.createTextNode(piece.text);
      if (!piece.hidden && !piece.look) return words;
      const span = document.createElement('span');
      if (!piece.hidden) {
        span.className = piece.look;
        span.append(words);
        return span;
      }
      const sign = document.createElement('span');
      sign.className = 'hidden';
      sign.append(words);
      if (piece.prefix === null || piece.prefix === 'plain') return sign;
      span.className = piece.prefix === 'bullet' ? 'md-bullet' : 'md-bar';
      span.append(sign);
      return span;
    });
    // A line break at the end shows only when something follows it.
    if (text.endsWith('\n')) nodes.push(document.createElement('br'));
    el.replaceChildren(...nodes);
    el.dataset['empty'] = String(text === '');
  };

  /** Puts the page's cursor where the model has it, and scrolls to it. */
  const place = () => {
    const el = box.current;
    const selection = window.getSelection();
    if (!el || !selection || document.activeElement !== el) return;
    const { text, start, end } = model.current;
    const pieces = toPieces(text);
    const point = (at: number): [Node, number] => {
      let i = pieces.findIndex((p) => !p.hidden && at > p.start && at <= p.start + p.text.length);
      if (i < 0) i = pieces.findIndex((p) => !p.hidden && p.start === at);
      const piece = pieces[i];
      const child = el.childNodes[i];
      if (piece && child) return [child.firstChild ?? child, at - piece.start];
      const next = pieces.findIndex((p) => p.start >= at);
      return [el, next < 0 ? pieces.length : next];
    };
    selection.setBaseAndExtent(...point(start), ...point(end));
    placed.current = { start: pageOffset('anchor') ?? start, end: pageOffset('focus') ?? end };
    if (end >= text.length) el.scrollTop = el.scrollHeight;
    else if (selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      const at = typeof range.getBoundingClientRect === 'function' && range.getBoundingClientRect();
      const view = el.getBoundingClientRect();
      if (at && at.height > 0) {
        if (at.bottom > view.bottom) el.scrollTop += at.bottom - view.bottom + 11;
        else if (at.top < view.top) el.scrollTop -= view.top - at.top + 11;
      }
    }
  };

  const pageOffset = (which: 'anchor' | 'focus'): number | null => {
    const el = box.current;
    const selection = window.getSelection();
    const node = which === 'anchor' ? selection?.anchorNode : selection?.focusNode;
    const offset = which === 'anchor' ? selection?.anchorOffset : selection?.focusOffset;
    if (!el || !node || offset === undefined || !el.contains(node)) return null;
    return offsetOf(el, node, offset);
  };

  /** Takes over a cursor the person moved. */
  const readSelection = () => {
    const a = pageOffset('anchor');
    const b = pageOffset('focus');
    if (a === null || b === null) return;
    if (placed.current?.start === a && placed.current.end === b) return;
    placed.current = null;
    const markup = readMarkup(model.current.text);
    const [start, end] = a <= b ? [a, b] : [b, a];
    // A selection covers what is seen; only a cursor needs to know which side of a sign it is on.
    model.current =
      start === end
        ? { ...model.current, start: settle(markup, start), end: settle(markup, start) }
        : { ...model.current, start, end };
    typing.current = false;
  };

  const show = (next: Model) => {
    model.current = next;
    draw();
    place();
    onChange(next.text);
  };

  const commit = (edit: Edit, typed = false) => {
    if (!(typed && typing.current)) {
      undo.current = [...undo.current.slice(1 - UNDO_MAX), model.current];
    }
    typing.current = typed;
    redo.current = [];
    show({ text: edit.text, start: edit.caret, end: edit.caret });
  };

  const insert = (text: string, from?: [number, number], typed = false): boolean => {
    const { text: now, start, end } = model.current;
    const [a, b] = from ?? [start, end];
    const room = maxLength - (b > a ? removeRange(now, a, b).text.length : now.length);
    const fits = cut(text, room);
    if (fits !== '' || b > a) {
      const edit = insertAt(now, a, b, fits);
      // The signs that keep bold over a line break may need the last bit of room.
      if (edit.text.length <= maxLength) commit(edit, typed);
      else return false;
    }
    return fits.length === text.length;
  };

  const step = (from: Model[], to: Model[]) => {
    const next = from.pop();
    if (!next) return;
    to.push(model.current);
    typing.current = false;
    show(next);
  };

  // The listeners below are added once and always need the newest functions.
  const latest = useRef({ insert, commit, readSelection, onChange });
  useLayoutEffect(() => {
    latest.current = { insert, commit, readSelection, onChange };
  });

  // The value changed from outside (sent: empty again).
  useLayoutEffect(() => {
    if (value === model.current.text) return;
    model.current = { text: value, start: value.length, end: value.length };
    undo.current = [];
    redo.current = [];
    typing.current = false;
    draw();
    place();
  }, [value]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.dataset['empty'] = String(model.current.text === '');

    const onBeforeInput = (event: InputEvent) => {
      if (event.isComposing || event.inputType === 'insertCompositionText') return;
      event.preventDefault();
      const now = latest.current;
      now.readSelection();
      const { text, start, end } = model.current;
      const type = event.inputType;
      if (type.startsWith('delete')) {
        const plain = start === end && type.endsWith('Backward') ? dropPrefix(text, start) : null;
        const [a, b] = start === end ? eraseRange(text, start, type) : [start, end];
        if (plain) now.commit(plain);
        else if (b > a) now.commit(removeRange(text, a, b));
      } else if (type === 'insertLineBreak' || type === 'insertParagraph') {
        now.insert('\n');
      } else if (type.startsWith('insert')) {
        const data = (event.data ?? event.dataTransfer?.getData('text/plain') ?? '').replace(
          /\r\n?/g,
          '\n',
        );
        now.insert(data, undefined, type === 'insertText' && /^\S$/u.test(data));
      }
    };

    /** The browser changed the box itself: composed characters (some languages need them). */
    const adopt = () => {
      const text = el.textContent;
      if (text === model.current.text) return;
      const selection = window.getSelection();
      const node = selection?.focusNode;
      const caret =
        node && el.contains(node) ? offsetOf(el, node, selection.focusOffset) : text.length;
      latest.current.commit({ text: cut(text, maxLength), caret: Math.min(caret, maxLength) });
    };
    const onInput = (event: Event) => {
      if (!(event as InputEvent).isComposing) adopt();
    };
    const onSelection = () => latest.current.readSelection();

    el.addEventListener('beforeinput', onBeforeInput);
    el.addEventListener('input', onInput);
    el.addEventListener('compositionend', adopt);
    document.addEventListener('selectionchange', onSelection);
    return () => {
      el.removeEventListener('beforeinput', onBeforeInput);
      el.removeEventListener('input', onInput);
      el.removeEventListener('compositionend', adopt);
      document.removeEventListener('selectionchange', onSelection);
    };
  }, [maxLength]);

  useImperativeHandle(ref, () => {
    const focus = () => {
      box.current?.focus();
      place();
    };
    return {
      focus,
      insert: (text) => {
        latest.current.readSelection();
        const all = latest.current.insert(text);
        // After the emoji popup has done its own focusing.
        if (document.activeElement !== box.current) requestAnimationFrame(focus);
        return all;
      },
    };
  }, []);

  /** The Markdown goes to the clipboard, so formatting survives a copy into another message. */
  const copy = (event: ClipboardEvent<HTMLDivElement>, remove: boolean) => {
    readSelection();
    const { text, start, end } = model.current;
    if (start === end) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', copyRange(text, start, end));
    if (remove) commit(removeRange(text, start, end));
  };

  return (
    <div
      ref={box}
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      aria-placeholder={placeholder}
      aria-disabled={disabled || undefined}
      data-placeholder={placeholder}
      contentEditable={disabled ? false : 'plaintext-only'}
      suppressContentEditableWarning
      spellCheck
      tabIndex={disabled ? -1 : 0}
      onKeyDown={(event) => {
        const key = event.key.toLowerCase();
        if (event.ctrlKey && !event.altKey && (key === 'z' || key === 'y')) {
          event.preventDefault();
          if (key === 'y' || event.shiftKey) step(redo.current, undo.current);
          else step(undo.current, redo.current);
          return;
        }
        onKeyDown?.(event);
      }}
      onPaste={onPaste}
      onCopy={(event) => copy(event, false)}
      onCut={(event) => copy(event, true)}
      onDragStart={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const el = box.current;
        const text = event.dataTransfer.getData('text/plain').replace(/\r\n?/g, '\n');
        const point = document.caretPositionFromPoint(event.clientX, event.clientY);
        if (!el || disabled || !text) return;
        const at =
          point && el.contains(point.offsetNode)
            ? settle(readMarkup(model.current.text), offsetOf(el, point.offsetNode, point.offset))
            : model.current.text.length;
        insert(text, [at, at]);
        el.focus();
      }}
      className={`md-chat message-input ${className}`}
    />
  );
}
