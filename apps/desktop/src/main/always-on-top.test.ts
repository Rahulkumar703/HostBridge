import { describe, expect, it, vi } from 'vitest';
import { createAlwaysOnTop } from './always-on-top';

function fake(initial: boolean, visible = true) {
  let top = initial;
  return {
    isDestroyed: () => false,
    isVisible: () => visible,
    setAlwaysOnTop: vi.fn((f: boolean) => void (top = f)),
    isAlwaysOnTop: () => top,
    moveTop: vi.fn(),
    /** What Windows does when another app takes the top band. */
    dropSilently: () => void (top = false),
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

  it('still answers "on" when the system dropped the window, and reassert puts it back', () => {
    const win = fake(true);
    const control = createAlwaysOnTop(win, vi.fn());
    win.dropSilently();
    expect(control.get()).toBe(true);
    control.reassert();
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(true);
    expect(win.isAlwaysOnTop()).toBe(true);
    expect(win.moveTop).toHaveBeenCalled();
  });

  it('reassert does nothing when the user turned it off or the window is hidden', () => {
    const off = fake(false);
    createAlwaysOnTop(off, vi.fn(), false).reassert();
    expect(off.moveTop).not.toHaveBeenCalled();
    expect(off.setAlwaysOnTop).not.toHaveBeenCalled();

    const hidden = fake(true, false);
    createAlwaysOnTop(hidden, vi.fn()).reassert();
    expect(hidden.moveTop).not.toHaveBeenCalled();
  });

  it('starts from the saved choice', () => {
    expect(createAlwaysOnTop(fake(false), vi.fn(), false).get()).toBe(false);
  });
});
