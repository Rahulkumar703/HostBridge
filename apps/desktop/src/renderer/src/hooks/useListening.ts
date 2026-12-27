import { useEffect, useState } from 'react';
import type { CaptionInput } from '@hostbridge/shared';
import { sourceKind, type SubtitlesAdapter } from '../subtitles/types';

/** A noisy microphone looks like speech all the time: without words the icon goes after this. */
export const LISTENING_MAX_MS = 8000;
/** After speech ended its words follow in under a second; if none come, it was only a noise. */
export const LISTENING_TAIL_MS = 2000;

const NONE: readonly CaptionInput[] = [];

/** Which inputs are being heard while their words are not there yet. */
export function useListening(
  adapter: SubtitlesAdapter | null,
  enabled: boolean,
): readonly CaptionInput[] {
  const [inputs, setInputs] = useState(NONE);
  useEffect(() => {
    if (!adapter || !enabled) return;
    const waiting = new Map<string, ReturnType<typeof setTimeout>>();
    const show = () => {
      const kinds = new Set([...waiting.keys()].map(sourceKind));
      const next: CaptionInput[] = [];
      if (kinds.has('mic')) next.push('mic');
      if (kinds.has('share')) next.push('screen');
      setInputs((prev) => (prev.join() === next.join() ? prev : next));
    };
    const stop = (id: string) => {
      clearTimeout(waiting.get(id));
      if (waiting.delete(id)) show();
    };
    const wait = (id: string, ms: number) => {
      clearTimeout(waiting.get(id));
      waiting.set(
        id,
        setTimeout(() => stop(id), ms),
      );
      show();
    };
    const offListening = adapter.onListening(({ sourceId, speaking }) => {
      if (speaking) wait(sourceId, LISTENING_MAX_MS);
      else if (waiting.has(sourceId)) wait(sourceId, LISTENING_TAIL_MS);
    });
    const offText = adapter.onText(({ sourceId, text }) => {
      if (text.trim() !== '') stop(sourceId);
    });
    return () => {
      offListening();
      offText();
      for (const timer of waiting.values()) clearTimeout(timer);
      setInputs(NONE);
    };
  }, [adapter, enabled]);
  return inputs;
}
