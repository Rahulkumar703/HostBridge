import { useCallback, useEffect, useState } from 'react';
import { CheckIcon, TrashIcon } from './Icons';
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
          label="Subtitle other people"
          description="Their voices and shared screen sound get subtitles and AI answers."
          checked={prefs.subtitleOthers}
          onChange={(subtitleOthers) => void update({ ...prefs, subtitleOthers })}
        />
        <Toggle
          label="Subtitle my own voice"
          description="Your microphone gets subtitles and AI answers too."
          checked={prefs.subtitleMyVoice}
          onChange={(subtitleMyVoice) => void update({ ...prefs, subtitleMyVoice })}
        />
        <Toggle
          label="Subtitle my computer sound"
          description="What this PC plays, like a video or a meeting, even when you are not sharing your screen."
          checked={prefs.subtitleMySound}
          onChange={(subtitleMySound) => void update({ ...prefs, subtitleMySound })}
        />
        <Toggle
          label="Auto copy finished lines"
          description="Each finished subtitle line is copied to the clipboard."
          checked={prefs.autoCopyLines}
          onChange={(autoCopyLines) => void update({ ...prefs, autoCopyLines })}
        />
        <Toggle
          label="Always scroll to the newest line"
          description="The list jumps to the newest line or answer, even if you scrolled up."
          checked={prefs.scrollToLatest}
          onChange={(scrollToLatest) => void update({ ...prefs, scrollToLatest })}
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
              className="btn btn-danger btn-sm"
              onClick={() => {
                setOffering(false);
                void update({ ...prefs, saveHistory: false }).then(async (ok) => {
                  if (ok) await api.deleteAll().catch(() => undefined);
                });
              }}
            >
              <TrashIcon />
              Delete it
            </button>
            <button
              type="button"
              className="btn-secondary-glass btn-sm"
              onClick={() => {
                setOffering(false);
                void update({ ...prefs, saveHistory: false });
              }}
            >
              <CheckIcon />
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
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setAsking(false);
                  void update({ ...prefs, saveHistory: true, historyNoticeAccepted: true });
                }}
              >
                <CheckIcon />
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
