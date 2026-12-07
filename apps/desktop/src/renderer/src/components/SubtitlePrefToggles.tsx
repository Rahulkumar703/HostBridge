import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { HistoryApi, SubtitlePrefs } from '@hostbridge/shared';
import { Dialog } from './ui/Dialog';
import { Toggle } from './ui/Toggle';

type PrefsApi = Pick<HistoryApi, 'getSubtitlePrefs' | 'setSubtitlePrefs'>;

/** Loads the subtitle preferences and saves each change at once. */
function useSubtitlePrefs(api: PrefsApi) {
  const [prefs, setPrefs] = useState<SubtitlePrefs | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api
      .getSubtitlePrefs()
      .then((p) => current && setPrefs(p))
      .catch(() => current && setError('Could not read these settings. Try again.'));
    return () => {
      current = false;
    };
  }, [api]);

  const update = useCallback(
    async (next: SubtitlePrefs): Promise<boolean> => {
      setError(null);
      try {
        setPrefs(await api.setSubtitlePrefs(next));
        return true;
      } catch {
        setError('Could not save the setting. Try again.');
        return false;
      }
    },
    [api],
  );
  return { prefs, error, update };
}

function Failure({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="alert-glass p-3 text-sm">
      {message}
    </p>
  ) : null;
}

/** Settings > Subtitles: auto copy of finished lines and the optional saved history. */
export function SubtitleHistoryToggles({ api }: { api: HistoryApi }) {
  const { prefs, error, update } = useSubtitlePrefs(api);
  const [asking, setAsking] = useState(false);
  const [offering, setOffering] = useState(false);

  if (!prefs) return <Failure message={error} />;

  return (
    <section aria-label="Copy and history" className="grid gap-2">
      <Failure message={error} />
      <div className="glass rounded-field px-4">
        <Toggle
          label="Auto copy finished lines"
          description="Each finished subtitle line is copied to the clipboard."
          checked={prefs.autoCopyLines}
          onChange={(autoCopyLines) => void update({ ...prefs, autoCopyLines })}
        />
        <Toggle
          label="Save subtitle and answer history on this PC"
          description="For rooms you own. Kept encrypted for up to 24 hours."
          checked={prefs.saveHistory}
          onChange={(on) => {
            if (!on) setOffering(true);
            else if (prefs.historyNoticeAccepted) void update({ ...prefs, saveHistory: true });
            else setAsking(true);
          }}
        />
      </div>

      {offering && (
        <div role="alertdialog" aria-label="Delete saved history too?" className="alert-glass p-3">
          <p className="mb-2 text-sm">Delete saved history too?</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-danger px-4 py-2"
              onClick={() => {
                setOffering(false);
                void update({ ...prefs, saveHistory: false }).then(async (ok) => {
                  if (ok) await api.deleteAll().catch(() => undefined);
                });
              }}
            >
              Delete it
            </button>
            <button
              type="button"
              className="btn-secondary-glass px-4 py-2"
              onClick={() => {
                setOffering(false);
                void update({ ...prefs, saveHistory: false });
              }}
            >
              Keep it
            </button>
          </div>
        </div>
      )}

      {asking &&
        createPortal(
          <Dialog
            title="Save history on this PC?"
            closeLabel="Cancel"
            onClose={() => setAsking(false)}
            footer={
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setAsking(false);
                  void update({ ...prefs, saveHistory: true, historyNoticeAccepted: true });
                }}
              >
                Turn on
              </button>
            }
          >
            <div className="grid gap-3 text-sm">
              <p>
                This stores other people&apos;s words, encrypted, on this PC for rooms you own. It
                is kept for up to 24 hours and deleted when the room ends.
              </p>
            </div>
          </Dialog>,
          document.body,
        )}
    </section>
  );
}

/** Settings > APIs & keys > Answers: copy each finished answer to the clipboard. */
export function AutoCopyAnswersToggle({ api }: { api: HistoryApi }) {
  const { prefs, error, update } = useSubtitlePrefs(api);
  if (!prefs) return <Failure message={error} />;
  return (
    <div className="grid gap-2">
      <Failure message={error} />
      <div className="glass rounded-field px-4">
        <Toggle
          label="Auto copy answers"
          description="Each finished answer is copied to the clipboard."
          checked={prefs.autoCopyAnswers}
          onChange={(autoCopyAnswers) => void update({ ...prefs, autoCopyAnswers })}
        />
      </div>
    </div>
  );
}
