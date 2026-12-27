import { describe, expect, it, vi } from 'vitest';
import { createWindowStack } from './window-stack';

function setup(wanted = true) {
  const order: string[] = [];
  const fake = (name: string) => {
    const handlers: Record<string, () => void> = {};
    const one = {
      visible: true,
      focused: false,
      isDestroyed: () => false,
      isVisible: () => one.visible,
      isFocused: () => one.focused,
      setAlwaysOnTop: vi.fn(),
      moveTop: () => void order.push(name),
      on: (event: string, listener: () => void) => (handlers[event] = listener),
      emit: (event: 'focus' | 'blur') => {
        one.focused = event === 'focus';
        handlers[event]?.();
      },
    };
    return one;
  };
  const main = fake('main');
  const browser = fake('browser');
  const on = { focus: vi.fn(), blur: vi.fn() };
  const top = { get: () => wanted, reassert: () => (wanted ? main.moveTop() : undefined) };
  const stack = createWindowStack(main, top, on);
  stack.add(browser);
  return { main, browser, stack, on, order };
}

describe('window stack', () => {
  it('keeps the window that was used last in front', () => {
    const t = setup();
    t.browser.emit('focus');
    expect(t.order).toEqual(['browser']); // the main window is not raised at all
    t.stack.reassert();
    expect(t.order).toEqual(['browser', 'main', 'browser']);
    t.order.length = 0;
    t.main.emit('focus');
    t.stack.reassert();
    expect(t.order).toEqual(['main', 'browser', 'main']);
  });

  it('counts the focus of either window as the focus of the app', () => {
    const t = setup();
    expect(t.stack.focused()).toBe(false);
    t.browser.emit('focus');
    expect(t.stack.focused()).toBe(true);
    expect(t.on.focus).toHaveBeenCalledTimes(1);
    t.browser.emit('blur');
    expect(t.stack.focused()).toBe(false);
    expect(t.on.blur).toHaveBeenCalledTimes(1);
  });

  it('raises nothing hidden, and nothing when always on top is off', () => {
    const t = setup();
    t.browser.visible = false;
    t.stack.reassert();
    expect(t.order).toEqual(['main']);
    const off = setup(false);
    off.browser.emit('focus');
    off.stack.reassert();
    expect(off.order).toEqual([]);
  });
});
