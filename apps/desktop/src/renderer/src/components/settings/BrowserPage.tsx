import { useEffect, useState } from 'react';
import { DEFAULT_BROWSER_PREFS, type BrowserApi } from '@hostbridge/shared';
import { ChatPasteSettings } from '../ChatPaste';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Toggle } from '../ui/Toggle';
import { SettingsGroup, SettingsRow } from './SettingsGroup';

/** Settings > ChatGPT & browser (ADR-0033). */
export function BrowserPage({ browser }: { browser: BrowserApi }) {
  const [keepLoaded, setKeepLoaded] = useState(DEFAULT_BROWSER_PREFS.keepLoaded);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'cleared' | 'failed' | null>(null);
  useEffect(() => {
    let current = true;
    void browser
      .getPrefs()
      .then((prefs) => current && setKeepLoaded(prefs.keepLoaded))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [browser]);

  async function clear() {
    setAsking(false);
    setBusy(true);
    setResult(null);
    try {
      await browser.clearData();
      setResult('cleared');
    } catch {
      setResult('failed');
    }
    setBusy(false);
  }

  return (
    <>
      <SettingsGroup title="ChatGPT">
        <ChatPasteSettings />
      </SettingsGroup>
      <SettingsGroup title="Browser">
        <Toggle
          label="Keep browser loaded"
          description="Opens faster, uses more memory."
          checked={keepLoaded}
          onChange={(on) =>
            void browser
              .setPrefs({ keepLoaded: on })
              .then((prefs) => setKeepLoaded(prefs.keepLoaded))
              .catch(() => undefined)
          }
        />
        <SettingsRow label="Sign-ins and website data">
          <button
            type="button"
            onClick={() => setAsking(true)}
            disabled={busy}
            className="btn-secondary-glass btn-sm"
          >
            Clear browser data
          </button>
        </SettingsRow>
      </SettingsGroup>
      {result === 'cleared' && (
        <p role="status" className="px-1 text-sm text-muted">
          Browser data cleared.
        </p>
      )}
      {result === 'failed' && (
        <p role="alert" className="alert-glass p-3 text-sm">
          Could not clear browser data. Try again.
        </p>
      )}
      {asking && (
        <ConfirmDialog
          title="Clear browser data?"
          confirmLabel="Clear"
          tone="danger"
          onConfirm={() => void clear()}
          onCancel={() => setAsking(false)}
        >
          This signs you out of websites and removes what they saved on this PC.
        </ConfirmDialog>
      )}
    </>
  );
}
