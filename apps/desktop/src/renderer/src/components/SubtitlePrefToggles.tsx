import { useCallback, useEffect, useState } from 'react';
import type { HistoryApi, SubtitlePrefs } from '@hostbridge/shared';
import { SUBTITLE_PREFS_CHANGED } from '../hooks/useSubtitlePrefs';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Toggle } from './ui/Toggle';

type PrefsApi = Pick<HistoryApi, 'getSubtitlePrefs' | 'setSubtitlePrefs'>;

/** Loads the subtitle preferences and saves each change at once; a running call follows it. */
function usePrefsForm(api: PrefsApi) {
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
    async (change: Partial<SubtitlePrefs>): Promise<boolean> => {
      setError(null);
      try {
        // The newest saved values first: another part of the page may have changed them.
        const latest = await api.getSubtitlePrefs();
        setPrefs(await api.setSubtitlePrefs({ ...latest, ...change }));
        window.dispatchEvent(new Event(SUBTITLE_PREFS_CHANGED));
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
    <p role="alert" className="alert-glass my-2 p-3 text-sm">
      {message}
    </p>
  ) : null;
}

/** Whose voice gets subtitles (Settings > Subtitles and the call options). */
export function SubtitleSourceToggles({ api }: { api: PrefsApi }) {
  const { prefs, error, update } = usePrefsForm(api);
  return (
    <>
      <Failure message={error} />
      {prefs && (
        <>
          <Toggle
            label="Other people"
            description="Their voices, and the sound of a screen they share."
            checked={prefs.subtitleOthers}
            onChange={(subtitleOthers) => void update({ subtitleOthers })}
          />
          <Toggle
            label="My own voice"
            checked={prefs.subtitleMyVoice}
            onChange={(subtitleMyVoice) => void update({ subtitleMyVoice })}
          />
          <Toggle
            label="My computer sound"
            description="What this PC plays, like a video or a meeting. You do not have to share your screen."
            checked={prefs.subtitleMySound}
            onChange={(subtitleMySound) => void update({ subtitleMySound })}
          />
        </>
      )}
    </>
  );
}

/** Settings > Subtitles: auto copy of finished lines and the optional saved history. */
export function SubtitleHistorySettings({
  api,
}: {
  api: PrefsApi & Pick<HistoryApi, 'deleteAll'>;
}) {
  const { prefs, error, update } = usePrefsForm(api);
  const [asking, setAsking] = useState(false);
  const [offering, setOffering] = useState(false);

  return (
    <>
      <Failure message={error} />
      {prefs && (
        <>
          <Toggle
            label="Auto copy finished lines"
            description="Each finished line goes to the clipboard."
            checked={prefs.autoCopyLines}
            onChange={(autoCopyLines) => void update({ autoCopyLines })}
          />
          <Toggle
            label="Save subtitles on this PC"
            description="For rooms you own and direct calls. Kept encrypted for up to 24 hours."
            checked={prefs.saveHistory}
            onChange={(on) => {
              if (!on) setOffering(true);
              else if (prefs.historyNoticeAccepted) void update({ saveHistory: true });
              else setAsking(true);
            }}
          />
        </>
      )}

      {offering && (
        <ConfirmDialog
          title="Delete saved history too?"
          tone="danger"
          confirmLabel="Delete it"
          cancelLabel="Keep it"
          onDismiss={() => setOffering(false)}
          onCancel={() => {
            setOffering(false);
            void update({ saveHistory: false });
          }}
          onConfirm={() => {
            setOffering(false);
            void update({ saveHistory: false }).then(async (ok) => {
              if (ok) await api.deleteAll().catch(() => undefined);
            });
          }}
        >
          Saving is turned off. Delete the history already saved on this PC too?
        </ConfirmDialog>
      )}

      {asking && (
        <ConfirmDialog
          title="Save history on this PC?"
          confirmLabel="Turn on"
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            void update({ saveHistory: true, historyNoticeAccepted: true });
          }}
        >
          This stores other people&apos;s words, encrypted, on this PC, for rooms you own and direct
          calls. It is kept for up to 24 hours and deleted when the room ends.
        </ConfirmDialog>
      )}
    </>
  );
}
