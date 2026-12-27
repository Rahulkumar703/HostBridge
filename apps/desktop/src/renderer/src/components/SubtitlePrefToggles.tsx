import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { HistoryApi, SubtitlePrefs } from '@hostbridge/shared';
import { SUBTITLE_PREFS_CHANGED } from '../hooks/useSubtitlePrefs';
import { MicIcon, ScreenIcon } from './Icons';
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

type SourceKey = 'subtitleMyVoice' | 'subtitleMySound' | 'subtitleOthers' | 'subtitleOthersScreen';

const SOURCES: readonly {
  who: string;
  about: string;
  voice: SourceKey;
  screen: SourceKey;
}[] = [
  {
    who: 'Me',
    about: 'Screen is the sound this PC plays.',
    voice: 'subtitleMyVoice',
    screen: 'subtitleMySound',
  },
  {
    who: 'Others',
    about: 'Screen is the sound of a screen they share.',
    voice: 'subtitleOthers',
    screen: 'subtitleOthersScreen',
  },
];

/** What gets captions (Settings > Captions and the call options): microphone, screen or both. */
export function CaptionSources({ api }: { api: PrefsApi }) {
  const { prefs, error, update } = usePrefsForm(api);
  const chip = (who: string, key: SourceKey, name: string, icon: ReactNode) => {
    const on = prefs?.[key] === true;
    return (
      <button
        type="button"
        aria-pressed={on}
        aria-label={`${who}: ${name}`}
        onClick={() => void update({ [key]: !on })}
        className={`btn ${on ? 'btn-primary' : 'btn-secondary-glass'} btn-sm [&_svg]:size-4`}
      >
        {icon}
        {name}
      </button>
    );
  };
  return (
    <>
      <Failure message={error} />
      {prefs &&
        SOURCES.map(({ who, about, voice, screen }) => (
          <div
            key={who}
            role="group"
            aria-label={who}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 short:py-2"
          >
            <div className="min-w-0">
              <div className="font-medium">{who}</div>
              <div className="text-sm text-muted">{about}</div>
            </div>
            <div className="flex gap-2">
              {chip(who, voice, 'Microphone', <MicIcon />)}
              {chip(who, screen, 'Screen', <ScreenIcon />)}
            </div>
          </div>
        ))}
      {prefs && !SOURCES.some((s) => prefs[s.voice] || prefs[s.screen]) && (
        <p role="status" className="py-3 text-sm text-warn short:py-2">
          Nothing is chosen, so no captions will show.
        </p>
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
            label="Save captions on this PC"
            description="What everyone says, in rooms you own and direct calls. Kept encrypted for up to 24 hours."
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
