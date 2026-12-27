import { DM_TEXT_MAX } from '@hostbridge/shared';
import type { ComponentProps, KeyboardEvent } from 'react';
import { AttachPopup } from '../AttachPopup';
import { COMPOSER_BUTTON, COMPOSER_INPUT, COMPOSER_ROW } from '../composerStyles';
import { SendIcon } from '../Icons';
import { MessageInput } from '../MessageInput';
import { useComposer } from '../useComposer';

/** The counter shows from this many characters on. */
export const COUNTER_FROM = DM_TEXT_MAX - 200;

/** Multiline composer: Enter sends, Shift+Enter makes a new line. */
export function Composer({
  name,
  max = DM_TEXT_MAX,
  captions,
  onSend,
}: {
  name: string;
  /** Longest text; room chats use the in-call limit. */
  max?: number;
  /** Which saved captions the clip offers, and how they are sent. */
  captions: ComponentProps<typeof AttachPopup>['captions'];
  onSend(text: string): void;
}) {
  const { text, setText, ref, insert, tooLong, input } = useComposer(max);
  const canSend = text.trim().length > 0;

  function submit() {
    const clean = text.trim();
    if (!clean) return;
    onSend(clean);
    setText('');
    ref.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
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
      className="shrink-0 px-3 pt-2 pb-3"
    >
      <div className="relative flex flex-col gap-1">
        {text.length >= max - 200 && (
          <p className="px-2 text-right text-xs text-muted">
            {tooLong && <span role="status">The end of the pasted text did not fit. </span>}
            {text.length} / {max}
          </p>
        )}
        <div className={COMPOSER_ROW}>
          <AttachPopup onEmoji={insert} captions={captions} />
          <MessageInput
            {...input}
            onKeyDown={onKeyDown}
            aria-label={`Message ${name}`}
            placeholder={`Message ${name}`}
            className={COMPOSER_INPUT}
          />
          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send message"
            title="Send message (Enter)"
            className={`ctl-glass-on ${COMPOSER_BUTTON}`}
          >
            <SendIcon />
          </button>
        </div>
      </div>
    </form>
  );
}
