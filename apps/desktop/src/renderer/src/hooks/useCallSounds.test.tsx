// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { CALL_RING_SECONDS } from '@hostbridge/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as sounds from '../realtime/appSounds';
import { useCallSounds } from './useCallSounds';

vi.mock('../realtime/appSounds', () => ({
  playRinging: vi.fn(),
  playCalling: vi.fn(),
  playCallWaiting: vi.fn(),
  RING_INTERVAL_MS: 3000,
}));

const QUIET = { incoming: null, inCall: false, calling: false } as {
  incoming: string | null;
  inCall: boolean;
  calling: boolean;
};
const run = (first: Partial<typeof QUIET>) =>
  renderHook((props: typeof QUIET) => useCallSounds(props), {
    initialProps: { ...QUIET, ...first },
  });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('call sounds', () => {
  it('rings until the call is answered or gone', () => {
    const hook = run({ incoming: 'm1' });
    vi.advanceTimersByTime(6000);
    expect(sounds.playRinging).toHaveBeenCalledTimes(3);
    hook.rerender(QUIET);
    vi.advanceTimersByTime(10_000);
    expect(sounds.playRinging).toHaveBeenCalledTimes(3);
    expect(sounds.playCallWaiting).not.toHaveBeenCalled();
  });

  it('makes one short sound when you are already in a call', () => {
    const hook = run({ inCall: true });
    hook.rerender({ ...QUIET, inCall: true, incoming: 'm1' });
    vi.advanceTimersByTime(10_000);
    expect(sounds.playCallWaiting).toHaveBeenCalledTimes(1);
    expect(sounds.playRinging).not.toHaveBeenCalled();
  });

  it('sounds while you wait for an answer, and stops with the missed call', () => {
    run({ inCall: true, calling: true });
    vi.advanceTimersByTime(CALL_RING_SECONDS * 1000 + 100);
    const rung = vi.mocked(sounds.playCalling).mock.calls.length;
    expect(rung).toBeGreaterThan(3);
    vi.advanceTimersByTime(20_000);
    expect(sounds.playCalling).toHaveBeenCalledTimes(rung);
  });
});
