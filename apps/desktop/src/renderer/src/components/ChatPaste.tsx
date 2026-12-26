import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type {
  BrowserApi,
  BrowserPrefs,
  BrowserPrefsUpdate,
  BrowserState,
  ChatPasteMode,
  ChatPasteStatus,
} from '@hostbridge/shared';
import { bridgeBrowser } from '../hooks/useBrowser';
import { MoreIcon, SendIcon } from './Icons';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Toggle } from './ui/Toggle';

/**
 * "Subtitles to ChatGPT" (browser mode, ADR-0033): one switch, shown in the browser bar and in
 * Settings, with the same notice the first time it is turned on.
 */

const SAVE_FAILED = 'Could not save the setting. Try again.';

/** Saves choices. A mode other than off asks first, until the notice has been accepted. */
function useChatPaste(bridge: BrowserApi | null, onSaved?: (prefs: BrowserPrefs) => void) {
  const [asking, setAsking] = useState<ChatPasteMode | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = useCallback(
    async (update: BrowserPrefsUpdate) => {
      setError(null);
      if (!bridge) return;
      try {
        const saved = await bridge.setPrefs(update);
        onSaved?.(saved);
      } catch {
        setError(SAVE_FAILED);
      }
    },
    [bridge, onSaved],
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
      title="Send subtitles to ChatGPT?"
      confirmLabel="Turn on"
      onCancel={() => setAsking(null)}
      onConfirm={() => {
        setAsking(null);
        void save({ pasteMode: asking, pasteNoticeAccepted: true });
      }}
    >
      Your subtitles, including other people&apos;s words and this PC&apos;s sound if you subtitle
      it, go to ChatGPT (OpenAI) on your signed-in account. OpenAI limits automated use of its
      website, so automatic sending could put your account at risk, and ChatGPT may act on anything
      someone says in the call.
    </ConfirmDialog>
  );

  return { choose, save, error, notice };
}

const LABEL = 'Subtitles to ChatGPT';

function barTitle(on: boolean, status: ChatPasteStatus): string {
  if (!on) return `${LABEL}: off`;
  return status === 'busy' ? 'Waiting for ChatGPT to finish' : 'Subtitles are sent to ChatGPT';
}

/** What needs saying in words. `ready` and `busy` show on the button only, so nothing jumps. */
function statusText(status: ChatPasteStatus, subtitlesOn: boolean): string {
  if (status === 'elsewhere') return 'Works only on chatgpt.com';
  if (!subtitlesOn) return 'Turn on subtitles to send them';
  if (status === 'draft') return 'Text is waiting in the message box. Send or clear it.';
  if (status === 'paused') return 'Message box not found. Sending is paused.';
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
        className={`${on ? 'ctl-glass-on' : 'ctl-glass'} !flex !h-9 !w-auto min-w-9 shrink-0 items-center justify-center gap-1.5 !px-2.5 text-sm short:!h-8 short:min-w-8 [&_svg]:size-4 [&_svg]:shrink-0`}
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

function SettingsChoice({ bridge }: { bridge: BrowserApi }) {
  const [prefs, setPrefs] = useState<BrowserPrefs | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const { choose, save, error, notice } = useChatPaste(bridge, setPrefs);

  useEffect(() => {
    let current = true;
    bridge
      .getPrefs()
      .then((next) => current && setPrefs(next))
      .catch(() => current && setLoadFailed(true));
    // While the browser is open, main reports a mode changed anywhere else.
    const unsubscribe = bridge.onState((state) => {
      if (state.open) setPrefs((value) => value && { ...value, pasteMode: state.pasteMode });
    });
    return () => {
      current = false;
      unsubscribe();
    };
  }, [bridge]);

  const message = error ?? (loadFailed ? 'Could not read these settings. Try again.' : null);
  return (
    <>
      {prefs && (
        <>
          <Toggle
            label="Send subtitles to ChatGPT"
            description="In browser mode, on chatgpt.com only."
            checked={prefs.pasteMode !== 'off'}
            onChange={(on) => void choose(on ? 'send' : 'off')}
          />
          {prefs.pasteMode !== 'off' && (
            <Toggle
              label="Send my own voice too"
              checked={prefs.pasteMyVoice}
              onChange={(pasteMyVoice) => void save({ pasteMyVoice })}
            />
          )}
        </>
      )}
      {message && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {message}
        </p>
      )}
      {notice}
    </>
  );
}

/** Settings > Subtitles: the same choice as the browser bar; hidden without the browser bridge. */
export function ChatPasteSettings() {
  const [bridge] = useState(bridgeBrowser);
  return bridge ? <SettingsChoice bridge={bridge} /> : null;
}
