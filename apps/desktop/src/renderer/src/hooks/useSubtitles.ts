import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { applyText, EMPTY_TEXT, isSourceIdle } from '../subtitles/subtitleText';
import type { CaptionInput } from '@hostbridge/shared';
import { useListening } from './useListening';
import type {
  SubtitleLine,
  SubtitleStatus,
  SubtitlesAdapter,
  SubtitleTextEvent,
} from '../subtitles/types';

export interface UseSubtitlesOptions {
  /** The engine bridge; null when the app has none (the control is then hidden). */
  adapter: SubtitlesAdapter | null;
  copyText(text: string): Promise<void>;
  /** Subtitles stop and clear when this turns false (leaving the call). */
  inCall: boolean;
  /** Copy each finished line on its own (a user preference, off by default). */
  autoCopyLines?: boolean;
}

export interface SubtitlesApi {
  available: boolean;
  enabled: boolean;
  status: SubtitleStatus;
  lines: readonly SubtitleLine[];
  /** Inputs being heard whose words are not there yet. */
  listening: readonly CaptionInput[];
  setEnabled(on: boolean): void;
  /** True when the source has no unfinished line. Stable identity; reads the latest lines. */
  isIdle(sourceId: string): boolean;
  pushPcm(sourceId: string, pcm: Int16Array): void;
}

/** The default bridge from the preload API, if the engine exposes it. */
export function bridgeAdapter(): SubtitlesAdapter | null {
  const bridge = (window as { hostbridge?: { subtitles?: SubtitlesAdapter } }).hostbridge;
  return bridge?.subtitles ?? null;
}

export function useSubtitles({
  adapter,
  copyText,
  inCall,
  autoCopyLines = false,
}: UseSubtitlesOptions): SubtitlesApi {
  const [enabled, setEnabledState] = useState(false);
  const [status, setStatus] = useState<SubtitleStatus>({ state: 'off' });
  const [text, dispatch] = useReducer(
    (state: typeof EMPTY_TEXT, action: SubtitleTextEvent | 'clear') =>
      action === 'clear' ? EMPTY_TEXT : applyText(state, action),
    EMPTY_TEXT,
  );
  const listening = useListening(adapter, enabled);
  const autoDone = useRef(new Set<number>());
  const linesRef = useRef(text.lines);
  linesRef.current = text.lines;
  const copyRef = useRef(copyText);
  copyRef.current = copyText;

  // Engine events: only while subtitles are on, so an idle app has no listeners.
  useEffect(() => {
    if (!adapter || !enabled) return;
    let cancelled = false;
    let ran = false;
    const offStatus = adapter.onStatus((next) => {
      setStatus(next);
      // The engine also stops by itself (the window was hidden for a while): then subtitles are
      // off everywhere, or the switch and the others in the call would still say they are on.
      if (next.state === 'off' && ran) setEnabledState(false);
      ran = next.state !== 'off';
    });
    const offText = adapter.onText((event) => dispatch(event));
    adapter
      .getStatus()
      .then((current) => {
        if (!cancelled) setStatus(current);
      })
      .catch(() => undefined);
    adapter.start().catch(() => {
      if (!cancelled) setStatus({ state: 'error', message: 'Captions could not start.' });
    });
    return () => {
      cancelled = true;
      offStatus();
      offText();
      void adapter.stop().catch(() => undefined);
      setStatus({ state: 'off' });
      dispatch('clear');
      autoDone.current.clear();
    };
  }, [adapter, enabled]);

  // Leaving the call turns subtitles off and drops every line.
  useEffect(() => {
    if (!inCall) setEnabledState(false);
  }, [inCall]);

  const setEnabled = useCallback(
    (on: boolean) => setEnabledState(on && adapter !== null),
    [adapter],
  );
  const isIdle = useCallback((sourceId: string) => isSourceIdle(linesRef.current, sourceId), []);
  const pushPcm = useCallback(
    (sourceId: string, pcm: Int16Array) => adapter?.pushPcm(sourceId, pcm),
    [adapter],
  );
  // Only when the user turned it on: each line is copied once, when it is finished (never partial
  // or empty text, never again on a re-render or a correction). A failed copy stays silent.
  useEffect(() => {
    if (!enabled || !autoCopyLines) return;
    for (const line of text.lines) {
      if (!line.final || line.text.trim() === '' || autoDone.current.has(line.id)) continue;
      autoDone.current.add(line.id);
      void copyRef.current(line.text).catch(() => undefined);
    }
  }, [text.lines, enabled, autoCopyLines]);

  return useMemo(
    () => ({
      available: adapter !== null,
      enabled,
      status,
      lines: text.lines,
      listening,
      setEnabled,
      isIdle,
      pushPcm,
    }),
    [adapter, enabled, status, text.lines, listening, setEnabled, isIdle, pushPcm],
  );
}

/** Keeps one adapter instance for the component's life. */
export function useBridgeAdapter(): SubtitlesAdapter | null {
  const [adapter] = useState(bridgeAdapter);
  return adapter;
}
