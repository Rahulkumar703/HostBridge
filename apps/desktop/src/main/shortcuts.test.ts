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

  it('hides everything when only another window is on screen, and brings all back', () => {
    const { registry, win, state, press } = setup();
    registerToggleShortcut(win, registry, 'Control+\\', true, () => state.visible);
    state.minimized = true; // the browser's own window is still there
    press();
    expect(win.hide).toHaveBeenCalledTimes(1);
    press();
    expect(win.restore).toHaveBeenCalledTimes(1);
    expect(win.show).toHaveBeenCalledTimes(1);
  });

  it('frees the key when switched off, registers it again when switched on', () => {
    const t = setup();
    const toggle = registerToggleShortcut(t.win, t.registry);
    expect(toggle.setEnabled(false)).toBe(true);
    expect(toggle.registered).toBe(false);
    expect(t.registry.unregister).toHaveBeenCalledTimes(1);
    expect(toggle.reregister()).toBe(false); // off on purpose: not registered again
    expect(t.registry.register).toHaveBeenCalledTimes(1);
    expect(toggle.setEnabled(true)).toBe(true);
    expect(toggle.registered).toBe(true);
  });

  it('starts unregistered when disabled, and stays off if the key is taken on enable', () => {
    const t = setup(false);
    const toggle = registerToggleShortcut(t.win, t.registry, 'Control+\\', false);
    expect(t.registry.register).not.toHaveBeenCalled();
    expect(toggle.setEnabled(true)).toBe(false);
    expect(toggle.registered).toBe(false);
  });

  it('registers the key again after sleep, and reports when it cannot', () => {
    const t = setup();
    const toggle = registerToggleShortcut(t.win, t.registry);
    expect(toggle.reregister()).toBe(true);
    expect(t.registry.unregister).toHaveBeenCalledTimes(1);
    expect(t.registry.register).toHaveBeenCalledTimes(2);

    const blocked = setup(false);
    const lost = registerToggleShortcut(blocked.win, blocked.registry);
    expect(lost.registered).toBe(false);
    expect(lost.reregister()).toBe(false); // still taken: the caller shows the window instead
  });

  it('brings a minimized window back instead of hiding it', () => {
    const { registry, win, state, press } = setup();
    registerToggleShortcut(win, registry);
    state.minimized = true;
    press();
    expect(win.restore).toHaveBeenCalled();
    expect(win.hide).not.toHaveBeenCalled();
  });

  it('rebinds: frees the old key and registers the new one', () => {
    const { registry, win } = setup();
    const toggle = registerToggleShortcut(win, registry, 'Control+A');
    expect(toggle.rebind('Control+B')).toBe(true);
    expect(registry.unregister).toHaveBeenCalledWith('Control+A');
    expect(registry.register).toHaveBeenLastCalledWith('Control+B', expect.any(Function));
    toggle.unregister();
    expect(registry.unregister).toHaveBeenLastCalledWith('Control+B');
  });

  it('restores the old key when the new one cannot be registered', () => {
    const { registry, win } = setup();
    const toggle = registerToggleShortcut(win, registry, 'Control+A');
    registry.register.mockImplementation((key: string) => key === 'Control+A');
    expect(toggle.rebind('Control+B')).toBe(false);
    expect(registry.register).toHaveBeenLastCalledWith('Control+A', expect.any(Function));
    expect(toggle.registered).toBe(true);
  });

  it('treats a throwing register as a failure', () => {
    const { registry, win } = setup();
    registry.register.mockImplementation(() => {
      throw new TypeError('Invalid accelerator');
    });
    expect(registerToggleShortcut(win, registry).registered).toBe(false);
  });

  it('reports a key conflict and frees nothing', () => {
    const { registry, win } = setup(false);
    const result = registerToggleShortcut(win, registry);
    expect(result.registered).toBe(false);
    result.unregister();
    expect(registry.unregister).not.toHaveBeenCalled();
  });
});
