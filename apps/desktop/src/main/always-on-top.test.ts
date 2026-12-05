import { describe, expect, it, vi } from 'vitest';
import { createAlwaysOnTop } from './always-on-top';

function fake(initial: boolean) {
  let top = initial;
  return {
    isDestroyed: () => false,
    setAlwaysOnTop: vi.fn((f: boolean) => void (top = f)),
    isAlwaysOnTop: () => top,
  };
}

describe('always on top', () => {
  it('applies the choice to the window at once, remembers it, and reports the state in effect', () => {
    const win = fake(true);
    const save = vi.fn();
    const control = createAlwaysOnTop(win, save);
    expect(control.get()).toBe(true);
    expect(control.set(false)).toBe(false);
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(false);
    expect(save).toHaveBeenCalledWith(false);
    expect(control.get()).toBe(false);
    expect(control.set(true)).toBe(true);
  });

  it('does nothing for a destroyed window', () => {
    const win = { ...fake(true), isDestroyed: () => true };
    const save = vi.fn();
    expect(createAlwaysOnTop(win, save).set(false)).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });
});
