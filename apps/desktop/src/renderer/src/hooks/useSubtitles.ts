import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { applyText, EMPTY_TEXT, isSourceIdle, linesToText } from '../subtitles/subtitleText';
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
  /** Copy each finished line on its own (a user preference, off by default). */
  autoCopyLines?: boolean;
}

export interface SubtitlesApi {
  available: boolean;
  enabled: boolean;
  status: SubtitleStatus;
  lines: readonly SubtitleLine[];
  /** Source ids that are speaking right now (never stored; cleared when subtitles go off). */
  listening: readonly string[];
  shareSound: boolean;
  voices: boolean;
  setEnabled(on: boolean): void;
  setShareSound(on: boolean): void;
  setVoices(on: boolean): void;
  /** True when the source has no unfinished line. Stable identity; reads the latest lines. */
  isIdle(sourceId: string): boolean;
  pushPcm(sourceId: string, pcm: Int16Array): void;
  copyAll(): Promise<boolean>;
  /** Copies one finished sentence (text only, no speaker name). False if unknown or unfinished. */
  copyLine(lineId: number): Promise<boolean>;
  /** The newest line that was copied on its own when it was finished (null before any). */
  autoCopiedId: number | null;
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
  autoCopyLines = false,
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
  const [listening, setListening] = useState<readonly string[]>([]);
  const [autoCopiedId, setAutoCopiedId] = useState<number | null>(null);
  const autoDone = useRef(new Set<number>());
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
    const offListening = adapter.onListening((event) =>
      setListening((prev) => {
        const has = prev.includes(event.sourceId);
        if (event.speaking === has) return prev;
        return event.speaking
          ? [...prev, event.sourceId]
          : prev.filter((id) => id !== event.sourceId);
      }),
    );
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
      offListening();
      setListening([]);
      void adapter.stop().catch(() => undefined);
      setStatus({ state: 'off' });
      dispatch('clear');
      autoDone.current.clear();
      setAutoCopiedId(null);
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
  // Only when the user turned it on: each line is copied once, when it is finished (never partial
  // or empty text, never again on a re-render or a correction). A failed copy stays silent.
  useEffect(() => {
    if (!enabled || !autoCopyLines) return;
    for (const line of text.lines) {
      if (!line.final || line.text.trim() === '' || autoDone.current.has(line.id)) continue;
      autoDone.current.add(line.id);
      void copy(line.text).then((ok) => {
        if (ok) setAutoCopiedId(line.id);
      });
    }
  }, [text.lines, enabled, autoCopyLines, copy]);
  const copyAll = useCallback(
    () => copy(linesToText(linesRef.current, (id) => nameRef.current(id))),
    [copy],
  );
  const copyLine = useCallback(
    async (lineId: number) => {
      const line = linesRef.current.find((item) => item.id === lineId);
      return line?.final ? copy(line.text) : false;
    },
    [copy],
  );

  return useMemo(
    () => ({
      available: adapter !== null,
      enabled,
      status,
      lines: text.lines,
      listening,
      shareSound,
      voices,
      setEnabled,
      setShareSound,
      setVoices,
      isIdle,
      pushPcm,
      copyAll,
      copyLine,
      autoCopiedId,
    }),
    [
      adapter,
      enabled,
      status,
      text.lines,
      listening,
      shareSound,
      voices,
      setEnabled,
      isIdle,
      pushPcm,
      copyAll,
      copyLine,
      autoCopiedId,
    ],
  );
}

/** Keeps one adapter instance for the component's life. */
export function useBridgeAdapter(): SubtitlesAdapter | null {
  const [adapter] = useState(bridgeAdapter);
  return adapter;
}
