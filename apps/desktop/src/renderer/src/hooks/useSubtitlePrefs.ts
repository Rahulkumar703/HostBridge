import { useEffect, useState } from 'react';
import { DEFAULT_SUBTITLE_PREFS, type SubtitlePrefs } from '@hostbridge/shared';

/** Fired on `window` after the settings dialog closed, so the call re-reads the subtitle prefs. */
export const SUBTITLE_PREFS_CHANGED = 'hostbridge:subtitle-prefs-changed';

/**
 * The subtitle preferences (auto copy, saving history). Read once, and again when
 * SUBTITLE_PREFS_CHANGED is fired; no polling. Every value is off when they cannot be read.
 */
export function useSubtitlePrefs(): SubtitlePrefs {
  const [prefs, setPrefs] = useState<SubtitlePrefs>(DEFAULT_SUBTITLE_PREFS);
  useEffect(() => {
    let current = true;
    const read = () => {
      const history = (
        window as { hostbridge?: { history?: { getSubtitlePrefs?(): Promise<SubtitlePrefs> } } }
      ).hostbridge?.history;
      if (!history?.getSubtitlePrefs) return;
      history
        .getSubtitlePrefs()
        .then((next) => {
          if (!current) return;
          // Keep the same object when nothing changed, so nothing re-renders for it.
          setPrefs((prev) =>
            prev.autoCopyLines === next.autoCopyLines &&
            prev.captionPosition === next.captionPosition &&
            prev.subtitleOthers === next.subtitleOthers &&
            prev.subtitleOthersScreen === next.subtitleOthersScreen &&
            prev.subtitleMyVoice === next.subtitleMyVoice &&
            prev.subtitleMySound === next.subtitleMySound &&
            prev.saveHistory === next.saveHistory &&
            prev.historyNoticeAccepted === next.historyNoticeAccepted
              ? prev
              : next,
          );
        })
        .catch(() => undefined);
    };
    read();
    window.addEventListener(SUBTITLE_PREFS_CHANGED, read);
    return () => {
      current = false;
      window.removeEventListener(SUBTITLE_PREFS_CHANGED, read);
    };
  }, []);
  return prefs;
}

/** Saves where the captions were put. The newest preferences are read first, so nothing is lost. */
export async function saveCaptionPosition(captionPosition: number): Promise<void> {
  const history = window.hostbridge?.history;
  if (!history) return;
  try {
    const prefs = await history.getSubtitlePrefs();
    await history.setSubtitlePrefs({ ...prefs, captionPosition });
    window.dispatchEvent(new Event(SUBTITLE_PREFS_CHANGED));
  } catch {
    // The place just is not remembered.
  }
}
