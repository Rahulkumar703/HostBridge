import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSnipGuard, SCREENSHOT_PAUSE_MS } from './snip-guard';

function setup(on = true) {
  const win = {
    isDestroyed: () => false,
    isFocused: () => false,
    setAlwaysOnTop: vi.fn(),
  };
  const top = { get: () => on, reassert: vi.fn() };
  const log = vi.fn();
  const guard = createSnipGuard(win, top, {
    list: () => Promise.resolve(''),
    listVerbose: () => Promise.resolve(''),
    platform: 'win32',
    log,
  });
  return { win, top, guard, log };
}

describe('screenshot pause key', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('lowers the window and stops reasserting', () => {
    const { guard, win, top } = setup();
    expect(guard.togglePause()).toBe(true);
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(false);
    guard.reassert();
    expect(top.reassert).not.toHaveBeenCalled();
  });

  it('restores when the window gets focus', () => {
    const { guard, top } = setup();
    guard.togglePause();
    guard.onFocus();
    expect(guard.suspended()).toBe(false);
    expect(top.reassert).toHaveBeenCalledTimes(1);
  });

  it('restores after 30 seconds', () => {
    const { guard, top } = setup();
    guard.togglePause();
    vi.advanceTimersByTime(SCREENSHOT_PAUSE_MS - 1);
    expect(top.reassert).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(top.reassert).toHaveBeenCalledTimes(1);
    expect(guard.suspended()).toBe(false);
  });

  it('a second press restores at once and cancels the timer', () => {
    const { guard, top } = setup();
    expect(guard.togglePause()).toBe(true);
    expect(guard.togglePause()).toBe(false);
    expect(top.reassert).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(SCREENSHOT_PAUSE_MS * 2);
    expect(top.reassert).toHaveBeenCalledTimes(1);
  });

  it('does nothing when always-on-top is off', () => {
    const { guard, win } = setup(false);
    expect(guard.togglePause()).toBe(false);
    expect(win.setAlwaysOnTop).not.toHaveBeenCalled();
    expect(guard.suspended()).toBe(false);
  });

  it('logs short events only', () => {
    const { guard, log } = setup();
    guard.togglePause();
    guard.togglePause();
    expect(log.mock.calls.map((c) => c[0])).toEqual([
      'snip-guard: screenshot pause started',
      'snip-guard: screenshot pause ended by key',
    ]);
  });
});
