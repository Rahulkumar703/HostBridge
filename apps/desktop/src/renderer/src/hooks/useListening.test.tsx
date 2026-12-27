// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SubtitleListening, SubtitleText } from '@hostbridge/shared';
import type { SubtitlesAdapter } from '../subtitles/types';
import { LISTENING_MAX_MS, LISTENING_TAIL_MS, useListening } from './useListening';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('shows the input until its words are there, or for a limited time', () => {
  let hear: (event: SubtitleListening) => void = () => undefined;
  let text: (event: SubtitleText) => void = () => undefined;
  const adapter = {
    onListening: (cb: typeof hear) => ((hear = cb), () => undefined),
    onText: (cb: typeof text) => ((text = cb), () => undefined),
  } as unknown as SubtitlesAdapter;
  const { result, rerender } = renderHook(({ on }) => useListening(adapter, on), {
    initialProps: { on: true },
  });
  const speak = (sourceId: string, speaking: boolean) =>
    act(() => hear({ type: 'listening', sourceId, speaking }));
  const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

  speak('share:computer', true);
  speak('mic:a', true);
  expect(result.current).toEqual(['mic', 'screen']);
  act(() => text({ sourceId: 'mic:a', seq: 0, text: 'hello', final: false }));
  expect(result.current).toEqual(['screen']);
  speak('share:computer', false); // only a noise: no words follow
  pass(LISTENING_TAIL_MS);
  expect(result.current).toEqual([]);
  speak('mic:a', true); // a noisy microphone
  pass(LISTENING_MAX_MS);
  expect(result.current).toEqual([]);
  speak('mic:a', true);
  rerender({ on: false });
  expect(result.current).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});
