import { DM_TEXT_MAX } from '@hostbridge/shared';
import { useRef, useState, type KeyboardEvent } from 'react';
import { EmojiPicker } from '../EmojiPicker';
import { SendIcon } from '../Icons';

/** The counter shows from this many characters on. */
export const COUNTER_FROM = DM_TEXT_MAX - 200;

/** Multiline composer: Enter sends, Shift+Enter makes a new line. */
export function Composer({
  name,
  max = DM_TEXT_MAX,
  onSend,
}: {
  name: string;
  /** Longest text; room chats use the in-call limit. */
  max?: number;
  onSend(text: string): void;
}) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  const canSend = text.trim().length > 0;

  function submit() {
    const clean = text.trim();
    if (!clean) return;
    onSend(clean);
    setText('');
    ref.current?.focus();
  }

  function insert(emoji: string) {
    const el = ref.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = (text.slice(0, start) + emoji + text.slice(end)).slice(0, max);
    setText(next);
    const caret = Math.min(start + emoji.length, next.length);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(caret, caret);
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="flex shrink-0 items-end gap-2 px-3 pt-2 pb-3"
    >
      <div className="min-w-0 flex-1">
        <textarea
          ref={ref}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          maxLength={max}
          rows={1}
          aria-label={`Message ${name}`}
          placeholder={`Message ${name}`}
          className="field-glass max-h-28 min-h-11 resize-none !rounded-field !py-2.5 focus-visible:outline-2 focus-visible:outline-accent"
        />
        {text.length >= max - 200 && (
          <p className="px-2 pt-1 text-right text-xs text-muted">
            {text.length} / {max}
          </p>
        )}
      </div>
      <EmojiPicker onPick={insert} />
      <button
        type="submit"
        disabled={!canSend}
        aria-label="Send message"
        title="Send message (Enter)"
        className="ctl-glass-on !h-11 !w-11 shrink-0 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 [&_svg]:size-5"
      >
        <SendIcon />
      </button>
    </form>
  );
}
