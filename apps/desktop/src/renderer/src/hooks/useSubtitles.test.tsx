// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { SubtitleStatus } from '@hostbridge/shared';
import { expect, it, vi } from 'vitest';
import type { SubtitlesAdapter } from '../subtitles/types';
import { useSubtitles } from './useSubtitles';

it('turns the switch off when the engine stopped by itself, but not while it starts', async () => {
  let report: (status: SubtitleStatus) => void = () => undefined;
  const adapter = {
    start: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    getStatus: vi.fn(async () => ({ state: 'off' })),
    onStatus: (listener: typeof report) => {
      report = listener;
      return () => undefined;
    },
    onText: () => () => undefined,
    onListening: () => () => undefined,
    pushPcm: () => undefined,
  } as unknown as SubtitlesAdapter;
  const { result } = renderHook(() =>
    useSubtitles({ adapter, copyText: async () => undefined, inCall: true }),
  );
  await act(async () => result.current.setEnabled(true));
  act(() => report({ state: 'off' }));
  expect(result.current.enabled).toBe(true);
  act(() => report({ state: 'on', engine: 'local' } as SubtitleStatus));
  act(() => report({ state: 'off' }));
  expect(result.current.enabled).toBe(false);
});
