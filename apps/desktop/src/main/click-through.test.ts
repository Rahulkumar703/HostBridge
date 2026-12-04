import { describe, expect, it, vi } from 'vitest';
import { createClickThrough } from './click-through';

function setup(opts: { visible?: boolean; canEnable?: boolean } = {}) {
  const win = {
    isVisible: vi.fn(() => opts.visible ?? true),
    setIgnoreMouseEvents: vi.fn(),
  };
  const onChange = vi.fn();
  const ct = createClickThrough(win, { canEnable: () => opts.canEnable ?? true, onChange });
  return { win, onChange, ct };
}

describe('click-through', () => {
  it('is off to start with', () => {
    expect(setup().ct.get()).toBe(false);
  });

  it('turns on and off, tells the window and reports each change once', () => {
    const { ct, win, onChange } = setup();
    expect(ct.set(true)).toBe(true);
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
    expect(ct.set(true)).toBe(true); // no change, no second report
    expect(ct.toggle()).toBe(false);
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
    expect(onChange.mock.calls).toEqual([[true], [false]]);
  });

  it('refuses to turn on when the toggle key is not registered, so the window cannot be lost', () => {
    const { ct, win } = setup({ canEnable: false });
    expect(ct.set(true)).toBe(false);
    expect(win.setIgnoreMouseEvents).not.toHaveBeenCalled();
  });

  it('refuses to turn on while the window is hidden', () => {
    expect(setup({ visible: false }).ct.set(true)).toBe(false);
  });

  it('always turns off, even when the window is hidden or the key is gone', () => {
    let visible = true;
    let can = true;
    const win = { isVisible: () => visible, setIgnoreMouseEvents: vi.fn() };
    const ct = createClickThrough(win, { canEnable: () => can, onChange: () => undefined });
    ct.set(true);
    visible = false;
    can = false;
    expect(ct.set(false)).toBe(false);
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
  });
});
