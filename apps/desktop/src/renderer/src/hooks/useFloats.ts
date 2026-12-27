import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_FLOAT_PREFS,
  type CaptionRow,
  type FloatLive,
  type FloatPrefs,
  type FloatPrefsUpdate,
} from '@hostbridge/shared';

const ignore = () => undefined;

export interface FloatsController {
  prefs: FloatPrefs;
  set(update: FloatPrefsUpdate): void;
  setCaptions(rows: CaptionRow[]): void;
  setLive(live: FloatLive): void;
}

/** The browser and the subtitles in windows of their own (ADR-0039). Main keeps the settings. */
export function useFloats(): FloatsController {
  const [prefs, setPrefs] = useState<FloatPrefs>(DEFAULT_FLOAT_PREFS);
  useEffect(() => {
    let current = true;
    const unsubscribe = window.hostbridge.floats.onPrefs(setPrefs);
    void window.hostbridge.floats
      .getPrefs()
      .then((saved) => current && setPrefs(saved))
      .catch(ignore);
    return () => {
      current = false;
      unsubscribe();
    };
  }, []);
  const set = useCallback(
    (update: FloatPrefsUpdate) =>
      void window.hostbridge.floats.setPrefs(update).then(setPrefs).catch(ignore),
    [],
  );
  const setCaptions = useCallback(
    (rows: CaptionRow[]) => void window.hostbridge.floats.setCaptions(rows).catch(ignore),
    [],
  );
  const setLive = useCallback(
    (live: FloatLive) => void window.hostbridge.floats.setLive(live).catch(ignore),
    [],
  );
  return useMemo(() => ({ prefs, set, setCaptions, setLive }), [prefs, set, setCaptions, setLive]);
}
