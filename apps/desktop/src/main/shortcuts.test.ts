import { describe, expect, it, vi } from 'vitest';
import { registerToggleShortcut } from './shortcuts';

function setup(canRegister = true) {
  let callback: () => void = () => undefined;
  const registry = {
    register: vi.fn((_key: string, cb: () => void) => {
      callback = cb;
      return canRegister;
    }),
    unregister: vi.fn(),
  };
  const state = { visible: true, minimized: false };
  const win = {
    isVisible: () => state.visible,
    isMinimized: () => state.minimized,
    hide: vi.fn(() => (state.visible = false)),
    show: vi.fn(() => (state.visible = true)),
    focus: vi.fn(),
    restore: vi.fn(() => (state.minimized = false)),
  };
  return { registry, win, state, press: () => callback() };
}

describe('registerToggleShortcut', () => {
  it('hides a visible window and shows it again', () => {
    const { registry, win, press } = setup();
    expect(registerToggleShortcut(win, registry).registered).toBe(true);
    press();
    expect(win.hide).toHaveBeenCalledTimes(1);
    press();
    expect(win.show).toHaveBeenCalledTimes(1);
    expect(win.focus).toHaveBeenCalledTimes(1);
  });

  it('brings a minimized window back instead of hiding it', () => {
    const { registry, win, state, press } = setup();
    registerToggleShortcut(win, registry);
    state.minimized = true;
    press();
    expect(win.restore).toHaveBeenCalled();
    expect(win.hide).not.toHaveBeenCalled();
  });

  it('reports a key conflict and frees nothing', () => {
    const { registry, win } = setup(false);
    const result = registerToggleShortcut(win, registry);
    expect(result.registered).toBe(false);
    result.unregister();
    expect(registry.unregister).not.toHaveBeenCalled();
  });
});
