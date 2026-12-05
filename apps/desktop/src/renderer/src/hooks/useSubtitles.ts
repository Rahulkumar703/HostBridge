import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  applyText,
  EMPTY_TEXT,
  isSourceIdle,
  lineToText,
  linesToText,
} from '../subtitles/subtitleText';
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
  /** Names come from LiveKit participants only: sourceId to display name. */
  nameOf(sourceId: string): string;
  /** Subtitles stop and clear when this turns false (leaving the call). */
  inCall: boolean;
}

export interface SubtitlesApi {
  available: boolean;
  enabled: boolean;
  status: SubtitleStatus;
  lines: readonly SubtitleLine[];
  shareSound: boolean;
  voices: boolean;
  setEnabled(on: boolean): void;
  setShareSound(on: boolean): void;
  setVoices(on: boolean): void;
  /** True when the source has no unfinished line. Stable identity; reads the latest lines. */
  isIdle(sourceId: string): boolean;
  pushPcm(sourceId: string, pcm: Int16Array): void;
  copyLine(line: SubtitleLine): Promise<boolean>;
  copyAll(): Promise<boolean>;
}

/** The default bridge from the preload API, if the engine exposes it. */
export function bridgeAdapter(): SubtitlesAdapter | null {
  const bridge = (window as { hostbridge?: { subtitles?: SubtitlesAdapter } }).hostbridge;
  return bridge?.subtitles ?? null;
}

export function useSubtitles({
  adapter,
  copyText,
  nameOf,
  inCall,
}: UseSubtitlesOptions): SubtitlesApi {
  const [enabled, setEnabledState] = useState(false);
  const [status, setStatus] = useState<SubtitleStatus>({ state: 'off' });
  const [shareSound, setShareSound] = useState(true);
  const [voices, setVoices] = useState(false);
  const [text, dispatch] = useReducer(
    (state: typeof EMPTY_TEXT, action: SubtitleTextEvent | 'clear') =>
      action === 'clear' ? EMPTY_TEXT : applyText(state, action),
    EMPTY_TEXT,
  );
  const linesRef = useRef(text.lines);
  linesRef.current = text.lines;
  const nameRef = useRef(nameOf);
  nameRef.current = nameOf;
  const copyRef = useRef(copyText);
  copyRef.current = copyText;

  // Engine events: only while subtitles are on, so an idle app has no listeners.
  useEffect(() => {
    if (!adapter || !enabled) return;
    let cancelled = false;
    const offStatus = adapter.onStatus((next) => setStatus(next));
    const offText = adapter.onText((event) => dispatch(event));
    adapter
      .getStatus()
      .then((current) => {
        if (!cancelled) setStatus(current);
      })
      .catch(() => undefined);
    adapter.start().catch(() => {
      if (!cancelled) setStatus({ state: 'error', message: 'Subtitles could not start.' });
    });
    return () => {
      cancelled = true;
      offStatus();
      offText();
      void adapter.stop().catch(() => undefined);
      setStatus({ state: 'off' });
      dispatch('clear');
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
  const copy = useCallback(async (value: string) => {
    try {
      await copyRef.current(value);
      return true;
    } catch {
      return false;
    }
  }, []);
  const copyLine = useCallback(
    (line: SubtitleLine) => copy(lineToText(nameRef.current(line.sourceId), line)),
    [copy],
  );
  const copyAll = useCallback(
    () => copy(linesToText(linesRef.current, (id) => nameRef.current(id))),
    [copy],
  );

  return useMemo(
    () => ({
      available: adapter !== null,
      enabled,
      status,
      lines: text.lines,
      shareSound,
      voices,
      setEnabled,
      setShareSound,
      setVoices,
      isIdle,
      pushPcm,
      copyLine,
      copyAll,
    }),
    [
      adapter,
      enabled,
      status,
      text.lines,
      shareSound,
      voices,
      setEnabled,
      isIdle,
      pushPcm,
      copyLine,
      copyAll,
    ],
  );
}

/** Keeps one adapter instance for the component's life. */
export function useBridgeAdapter(): SubtitlesAdapter | null {
  const [adapter] = useState(bridgeAdapter);
  return adapter;
}
