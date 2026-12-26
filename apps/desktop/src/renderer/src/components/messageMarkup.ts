import { DIVIDER, FENCE, HEADING, INLINE, ITEM, QUOTE } from './Markdown';

/**
 * The Markdown of a message while it is written (MessageInput.tsx). The text stays Markdown; these
 * functions say which characters are signs that the box hides, and change the text so that hidden
 * signs never stay behind. They follow the rules of the chat view (Markdown.tsx).
 */

/** Signs around words: `**` before and after. The words are [openEnd, closeStart). */
interface Mark {
  start: number;
  openEnd: number;
  closeStart: number;
  end: number;
}

/** Signs at the start of a line (`## `, `- `, `> `), hidden or drawn as something else. */
interface Prefix {
  start: number;
  end: number;
  look: 'plain' | 'bullet' | 'quote';
}

export interface Markup {
  marks: Mark[];
  prefixes: Prefix[];
  /** For every character: hidden, and its classes. */
  hidden: boolean[];
  looks: string[];
}

export interface Piece {
  start: number;
  text: string;
  look: string;
  hidden: boolean;
  /** What is drawn in place of a hidden prefix. */
  prefix: Prefix['look'] | null;
}

export function readMarkup(source: string): Markup {
  const marks: Mark[] = [];
  const prefixes: Prefix[] = [];
  const hidden = Array<boolean>(source.length).fill(false);
  const looks = Array<string>(source.length).fill('');
  const look = (from: number, to: number, name: string) => {
    for (let i = from; i < to; i++) looks[i] = looks[i] ? `${looks[i]} ${name}` : name;
  };
  const hide = (from: number, to: number) => hidden.fill(true, from, to);

  const inline = (text: string, base: number) => {
    let at = 0;
    while (at < text.length) {
      const m = INLINE.exec(text.slice(at));
      if (!m) return;
      const [all, , code, both, bold, italic, struck] = m;
      const start = base + at + m.index;
      at += m.index + all.length;
      const words = code ?? both ?? bold ?? italic ?? struck;
      if (words === undefined) continue; // a link stays as it is typed, with its address
      const size = (all.length - words.length) / 2;
      const openEnd = start + size;
      const closeStart = openEnd + words.length;
      marks.push({ start, openEnd, closeStart, end: closeStart + size });
      hide(start, openEnd);
      hide(closeStart, closeStart + size);
      if (code !== undefined) {
        look(openEnd, closeStart, 'md-code');
        continue;
      }
      if (both !== undefined || bold !== undefined) look(openEnd, closeStart, 'md-strong');
      if (both !== undefined || italic !== undefined) look(openEnd, closeStart, 'italic');
      if (struck !== undefined) look(openEnd, closeStart, 'line-through');
      inline(words, openEnd);
    }
  };

  let fence: string | null = null;
  let start = 0;
  for (const line of source.split('\n')) {
    const end = start + line.length;
    const opening = FENCE.exec(line);
    const closing: boolean =
      fence !== null && line.trim().startsWith(fence) && /^[`~]+$/.test(line.trim());
    if (closing || (fence === null && opening)) {
      look(start, end, 'text-muted');
      fence = closing ? null : (opening?.[1] ?? '```');
    } else if (fence !== null) {
      look(start, end, 'font-mono');
    } else if (DIVIDER.test(line)) {
      look(start, end, 'text-muted');
    } else {
      const item = ITEM.exec(line);
      const sign = HEADING.test(line)
        ? /^\s*#+\s+/.exec(line)
        : item?.[2]
          ? /^\s*[-*+]\s+/.exec(line)
          : QUOTE.test(line)
            ? /^\s*> ?/.exec(line)
            : null;
      let from = start;
      if (sign) {
        const kind = item?.[2] ? 'bullet' : HEADING.test(line) ? 'plain' : 'quote';
        // The indentation of a nested bullet stays.
        from = start + (kind === 'bullet' ? (item?.[1]?.length ?? 0) : 0);
        prefixes.push({ start: from, end: start + sign[0].length, look: kind });
        from = start + sign[0].length;
        hide(prefixes[prefixes.length - 1]?.start ?? from, from);
        if (kind === 'plain') look(from, end, 'md-strong');
      }
      inline(source.slice(from, end), from);
    }
    start = end + 1;
  }
  return { marks, prefixes, hidden, looks };
}

/** The text in runs that look the same; joined they are the text again. */
export function toPieces(source: string, markup: Markup = readMarkup(source)): Piece[] {
  const { hidden, looks, prefixes } = markup;
  const signs = new Map(prefixes.map((p) => [p.start, p]));
  const out: Piece[] = [];
  for (let i = 0; i < source.length;) {
    const prefix = signs.get(i);
    let end = prefix ? prefix.end : i + 1;
    if (!prefix) {
      while (
        end < source.length &&
        !signs.has(end) &&
        hidden[end] === hidden[i] &&
        looks[end] === looks[i]
      ) {
        end++;
      }
    }
    out.push({
      start: i,
      text: source.slice(i, end),
      look: looks[i] ?? '',
      hidden: hidden[i] ?? false,
      prefix: prefix?.look ?? null,
    });
    i = end;
  }
  return out;
}

/** Where typing goes for a cursor beside hidden signs: outside the words, but after a line's sign. */
export function settle(markup: Markup, position: number): number {
  let at = position;
  for (let moved = true; moved;) {
    const before = at;
    for (const m of markup.marks) {
      if (at > m.start && at <= m.openEnd) at = m.start;
      else if (at >= m.closeStart && at < m.end) at = m.end;
    }
    for (const p of markup.prefixes) if (at >= p.start && at < p.end) at = p.end;
    moved = at !== before;
  }
  return at;
}

export interface Edit {
  text: string;
  caret: number;
}

/** Keeps the visible characters that `keep` accepts, with the signs that still have words. */
function rebuild(source: string, markup: Markup, keep: (i: number) => boolean, line: boolean) {
  const kept = markup.hidden.map((hidden, i) => !hidden && keep(i));
  const visible = [...kept];
  for (const m of markup.marks) {
    if (!visible.slice(m.openEnd, m.closeStart).includes(true)) continue;
    kept.fill(true, m.start, m.openEnd);
    kept.fill(true, m.closeStart, m.end);
  }
  // A line keeps its sign while it is a line of its own.
  for (const p of markup.prefixes) {
    const lineStart = source.lastIndexOf('\n', p.start - 1);
    if (p.start === 0 || lineStart < 0 ? line : visible[lineStart]) {
      kept.fill(true, p.start, p.end);
    }
  }
  return kept;
}

/** Takes the visible characters of a range away, and signs that have no words left. */
export function removeRange(source: string, start: number, end: number): Edit {
  const markup = readMarkup(source);
  const outside = (i: number) => i < start || i >= end;
  if (!markup.hidden.some((hidden, i) => !hidden && outside(i))) return { text: '', caret: 0 };
  const kept = rebuild(source, markup, outside, true);
  const pick = (to: number) =>
    source
      .slice(0, to)
      .split('')
      .filter((_, i) => kept[i])
      .join('');
  return { text: pick(source.length), caret: pick(start).length };
}

/** The Markdown of a selection, for the clipboard. */
export function copyRange(source: string, start: number, end: number): string {
  const markup = readMarkup(source);
  if (settle(markup, start) <= settle(markup, 0) && settle(markup, end) >= source.length) {
    return source;
  }
  const kept = rebuild(source, markup, (i) => i >= start && i < end, false);
  return source
    .split('')
    .filter((_, i) => kept[i])
    .join('');
}

/** Puts text in place of a range. */
export function insertAt(source: string, start: number, end: number, value: string): Edit {
  const base = end > start ? removeRange(source, start, end) : { text: source, caret: start };
  const markup = readMarkup(base.text);
  let at = base.caret;
  let text = value;
  if (value.includes('\n')) {
    // A new line above a bullet or heading leaves its sign with it.
    const prefix = markup.prefixes.find((p) => p.end === at);
    if (prefix && value === '\n') at = prefix.start;
    // Bold cannot go over a line break: close it before and open it again after.
    const around = markup.marks.filter((m) => at > m.openEnd && at < m.closeStart);
    const open = around.map((m) => base.text.slice(m.start, m.openEnd));
    const close = around.map((m) => base.text.slice(m.closeStart, m.end)).reverse();
    text = `${close.join('')}${value}${open.join('')}`;
  }
  return { text: base.text.slice(0, at) + text + base.text.slice(at), caret: at + text.length };
}

/** Backspace at the start of a bullet, heading or quote: makes it a normal line. Else null. */
export function dropPrefix(source: string, caret: number): Edit | null {
  const prefix = readMarkup(source).prefixes.find((p) => p.end === caret);
  return prefix
    ? { text: source.slice(0, prefix.start) + source.slice(prefix.end), caret: prefix.start }
    : null;
}

/**
 * What a delete key takes at a cursor: a whole character (also a joined emoji), a word with the
 * space beside it, or the rest of the line. Only what is seen counts. The browser gives no range
 * for a text-only box, so it is found here.
 */
export function eraseRange(source: string, caret: number, inputType: string): [number, number] {
  const { hidden } = readMarkup(source);
  const seen = [...hidden.keys()].filter((i) => !hidden[i]);
  const text = seen.map((i) => source[i]).join('');
  const at = seen.filter((i) => i < caret).length;
  const back = inputType.endsWith('Backward');
  const word = inputType.startsWith('deleteWord');
  const near = back ? text.slice(Math.max(0, at - 200), at) : text.slice(at, at + 200);

  let size = 0;
  if (word || inputType.startsWith('deleteContent')) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: word ? 'word' : 'grapheme' });
    const parts = [...segmenter.segment(near)].map((s) => s.segment);
    if (back) parts.reverse();
    let words = 0;
    for (const part of parts) {
      const space = word && part.trim() === '';
      // One word, with the spaces before (Backspace) or after it (Delete); never over a new line.
      if (size > 0 && (part.includes('\n') || (words > 0 && (back || !space)))) break;
      size += part.length;
      if (!space) words++;
      if (!word || part.includes('\n')) break;
    }
  } else {
    const line = back ? near.slice(near.lastIndexOf('\n') + 1) : (near.split('\n')[0] ?? '');
    size = line.length;
  }
  const first = seen[back ? at - size : at];
  const last = seen[(back ? at : at + size) - 1];
  return size === 0 || first === undefined || last === undefined
    ? [caret, caret]
    : [first, last + 1];
}
