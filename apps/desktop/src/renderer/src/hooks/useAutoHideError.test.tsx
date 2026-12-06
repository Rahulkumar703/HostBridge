// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEVICE_ERROR_HIDE_MS } from '../realtime/errorMessages';
import type { CallState } from '../realtime/types';
import { useAutoHideError } from './useAutoHideError';

type S = Pick<CallState, 'error' | 'errorSeq'>;
const camera: S = { error: { kind: 'device_in_use', device: 'camera' }, errorSeq: 1 };

describe('useAutoHideError', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('hides a device error after the delay and shows a repeat again', () => {
    const { result, rerender } = renderHook(({ s }: { s: S }) => useAutoHideError(s), {
      initialProps: { s: camera },
    });
    expect(result.current).toEqual(camera.error);
    act(() => void vi.advanceTimersByTime(DEVICE_ERROR_HIDE_MS));
    expect(result.current).toBeNull();

    rerender({ s: { error: { kind: 'device_in_use', device: 'camera' }, errorSeq: 2 } });
    expect(result.current).not.toBeNull();
    act(() => void vi.advanceTimersByTime(DEVICE_ERROR_HIDE_MS));
    expect(result.current).toBeNull();
  });

  it('keeps connection errors', () => {
    const s: S = { error: { kind: 'connection_lost' }, errorSeq: 1 };
    const { result } = renderHook(() => useAutoHideError(s));
    act(() => void vi.advanceTimersByTime(DEVICE_ERROR_HIDE_MS * 5));
    expect(result.current).toEqual(s.error);
  });
});
