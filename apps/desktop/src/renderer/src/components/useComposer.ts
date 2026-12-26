import { useRef, useState, type ClipboardEvent } from 'react';
import type { MessageInputHandle } from './MessageInput';
import { pastedMarkdown } from './pasteMarkdown';

/**
 * The text of a chat's message box (in a call and in Messages), as Markdown: inserting emoji at
 * the cursor, and pasting with the formatting kept. `tooLong` is true when a paste did not fit.
 * Spread `input` on a MessageInput.
 */
export function useComposer(max: number) {
  const [text, setText] = useState('');
  const [tooLong, setTooLong] = useState(false);
  const ref = useRef<MessageInputHandle>(null);

  const change = (value: string) => {
    setText(value);
    if (value.length < max - 1) setTooLong(false);
  };

  function onPaste(event: ClipboardEvent<HTMLDivElement>) {
    event.preventDefault();
    const plain = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    const markdown = pastedMarkdown(plain, event.clipboardData.getData('text/html'));
    const all = ref.current?.insert(markdown ?? plain) ?? true;
    setTooLong(!all);
  }

  return {
    text,
    setText: change,
    ref,
    insert: (value: string) => void ref.current?.insert(value),
    tooLong,
    input: { ref, value: text, maxLength: max, onChange: change, onPaste },
  };
}
