import { useCallback, useState, type ReactNode } from 'react';
import type {
  BrowserApi,
  BrowserPrefsUpdate,
  BrowserState,
  ChatPasteMode,
  ChatPasteStatus,
} from '@hostbridge/shared';
import { bridgeBrowser } from '../hooks/useBrowser';
import { MoreIcon, SendIcon } from './Icons';
import { ConfirmDialog } from './ui/ConfirmDialog';

/**
 * "Subtitles to ChatGPT" (browser mode, ADR-0033): one switch, in the browser bar, with a
 * notice the first time. It sends whatever gets captions.
 */

const SAVE_FAILED = 'Could not save the setting. Try again.';

/** Saves choices. A mode other than off asks first, until the notice has been accepted. */
function useChatPaste(bridge: BrowserApi | null) {
  const [asking, setAsking] = useState<ChatPasteMode | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = useCallback(
    async (update: BrowserPrefsUpdate) => {
      setError(null);
      if (!bridge) return;
      try {
        await bridge.setPrefs(update);
      } catch {
        setError(SAVE_FAILED);
      }
    },
    [bridge],
  );

  async function choose(pasteMode: ChatPasteMode) {
    setError(null);
    if (!bridge) return;
    if (pasteMode !== 'off') {
      try {
        if (!(await bridge.getPrefs()).pasteNoticeAccepted) return setAsking(pasteMode);
      } catch {
        return setError(SAVE_FAILED);
      }
    }
    await save({ pasteMode });
  }

  const notice = asking && (
    <ConfirmDialog
      title="Send captions to ChatGPT?"
      confirmLabel="Turn on"
      onCancel={() => setAsking(null)}
      onConfirm={() => {
        setAsking(null);
        void save({ pasteMode: asking, pasteNoticeAccepted: true });
      }}
    >
      Everything that gets captions, including other people&apos;s words, goes to ChatGPT (OpenAI)
      on your signed-in account. Settings &gt; Captions says whose sound that is. OpenAI limits
      automated use of its website, so automatic sending could put your account at risk, and ChatGPT
      may act on anything someone says in the call.
    </ConfirmDialog>
  );

  return { choose, error, notice };
}

const LABEL = 'Captions to ChatGPT';

function barTitle(on: boolean, status: ChatPasteStatus): string {
  if (!on) return `${LABEL}: off`;
  return status === 'busy' ? 'Waiting for ChatGPT to finish' : 'Captions are sent to ChatGPT';
}

/** What needs saying in words. `ready` and `busy` show on the button only, so nothing jumps. */
function statusText(status: ChatPasteStatus, subtitlesOn: boolean): string {
  if (status === 'elsewhere') return 'Works only on chatgpt.com';
  if (!subtitlesOn) return 'Turn on captions to send them';
  if (status === 'draft') return 'Text is waiting in the message box. Send or clear it.';
  if (status === 'check') return 'ChatGPT asks if you are human. Answer it on the page.';
  if (status === 'paused') return 'The message box of ChatGPT is not ready. Trying again.';
  return '';
}

/**
 * The browser bar's control (ADR-0033). Gives the bar two parts: the button, and the quiet row
 * that goes between the bar and the website's box.
 */
export function useChatPasteBar(
  state: BrowserState,
  subtitlesOn: boolean,
): { button: ReactNode; row: ReactNode } {
  const [bridge] = useState(bridgeBrowser);
  const { pasteMode: mode, pasteStatus: status } = state;
  const { choose, error, notice } = useChatPaste(bridge);
  const on = mode !== 'off';
  const Icon = on && status === 'busy' ? MoreIcon : SendIcon;
  const text = statusText(status, subtitlesOn);
  if (!bridge) return { button: null, row: null };
  return {
    button: (
      <button
        type="button"
        onClick={() => void choose(on ? 'off' : 'send')}
        aria-pressed={on}
        aria-label={LABEL}
        title={barTitle(on, status)}
        className={`${on ? 'ctl-glass-on' : 'bar-btn'} !flex !h-9 !w-auto min-w-9 shrink-0 items-center justify-center gap-1.5 !px-2.5 text-sm short:!h-8 short:min-w-8 [&_svg]:size-4 [&_svg]:shrink-0`}
      >
        <Icon />
        <span aria-hidden className="whitespace-nowrap @max-2xl:hidden">
          ChatGPT
        </span>
      </button>
    ),
    row: (
      <>
        {/* Stays mounted while on, so a change is announced; takes no room while empty. */}
        {on && (
          <p
            role="status"
            data-testid="chat-paste-status"
            className={
              text ? 'glass shrink-0 rounded-full px-3 py-1 text-center text-xs' : 'sr-only'
            }
          >
            {text}
          </p>
        )}
        {error && (
          <p role="alert" className="alert-glass shrink-0 px-3 py-1 text-center text-xs">
            {error}
          </p>
        )}
        {notice}
      </>
    ),
  };
}
