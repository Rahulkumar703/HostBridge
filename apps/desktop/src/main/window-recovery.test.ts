import { describe, expect, it, vi } from 'vitest';
import { floorOpacity, reclampToDisplay, retryOnce } from './window-recovery';

const area = { x: 0, y: 0, width: 1920, height: 1040 };

function placeable(bounds: { x: number; y: number; width: number; height: number }, max = false) {
  const win = {
    isDestroyed: () => false,
    isMaximized: () => max,
    getBounds: () => bounds,
    setBounds: vi.fn(),
  };
  return win;
}

describe('reclampToDisplay', () => {
  it('moves a window that is off the screen back inside', () => {
    const win = placeable({ x: 2500, y: -300, width: 960, height: 676 });
    expect(reclampToDisplay(win, () => area)).toBe(true);
    expect(win.setBounds).toHaveBeenCalledWith({ x: 960, y: 0, width: 960, height: 676 });
  });

  it('leaves a window that is already inside, and a maximized one', () => {
    const inside = placeable({ x: 10, y: 10, width: 960, height: 676 });
    expect(reclampToDisplay(inside, () => area)).toBe(false);
    const max = placeable({ x: 9000, y: 0, width: 960, height: 676 }, true);
    expect(reclampToDisplay(max, () => area)).toBe(false);
    expect(inside.setBounds).not.toHaveBeenCalled();
    expect(max.setBounds).not.toHaveBeenCalled();
  });
});

describe('reclampToDisplay in full screen', () => {
  it('leaves a full screen window alone', () => {
    const win = {
      ...placeable({ x: 0, y: 0, width: 1920, height: 1080 }),
      isFullScreen: () => true,
    };
    expect(reclampToDisplay(win, () => area)).toBe(false);
    expect(win.setBounds).not.toHaveBeenCalled();
  });
});

describe('floorOpacity', () => {
  it('raises opacity below 30% to 30% and leaves other values', () => {
    const low = { isDestroyed: () => false, getOpacity: () => 0.05, setOpacity: vi.fn() };
    expect(floorOpacity(low)).toBe(true);
    expect(low.setOpacity).toHaveBeenCalledWith(0.3);
    const ok = { isDestroyed: () => false, getOpacity: () => 0.3, setOpacity: vi.fn() };
    expect(floorOpacity(ok)).toBe(false);
    expect(ok.setOpacity).not.toHaveBeenCalled();
  });
});

describe('retryOnce', () => {
  it('tries again once after the delay when the first try fails', () => {
    const attempt = vi.fn(() => false);
    let later: (() => void) | undefined;
    const schedule = vi.fn((fn: () => void) => (later = fn));
    expect(retryOnce(attempt, 2000, schedule)).toBe(false);
    expect(schedule).toHaveBeenCalledWith(expect.any(Function), 2000);
    later?.();
    expect(attempt).toHaveBeenCalledTimes(2);
    expect(schedule).toHaveBeenCalledTimes(1); // the retry does not schedule another
  });

  it('does not retry after success', () => {
    const schedule = vi.fn();
    expect(retryOnce(() => true, 2000, schedule)).toBe(true);
    expect(schedule).not.toHaveBeenCalled();
  });
});
