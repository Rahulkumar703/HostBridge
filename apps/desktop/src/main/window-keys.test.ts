import { DEFAULT_KEYMAP } from '@hostbridge/shared';
import { describe, expect, it, vi } from 'vitest';
import { registerWindowKeys, type WindowKeyAction } from './window-keys';
import type { Rect } from './window-placement';

const area: Rect = { x: 0, y: 0, width: 1920, height: 1040 };

function setup(
  opts: {
    visible?: boolean;
    minimized?: boolean;
    taken?: string[];
    enabled?: Partial<Record<WindowKeyAction, boolean>>;
  } = {},
) {
  const callbacks = new Map<string, () => void>();
  const registry = {
    register: vi.fn((accelerator: string, cb: () => void) => {
      if (opts.taken?.includes(accelerator)) return false;
      callbacks.set(accelerator, cb);
      return true;
    }),
    unregister: vi.fn((accelerator: string) => void callbacks.delete(accelerator)),
  };
  let bounds: Rect = { x: 100, y: 100, width: 640, height: 420 };
  let opacity = 1;
  const win = {
    isVisible: () => opts.visible ?? true,
    isMinimized: () => opts.minimized ?? false,
    getBounds: () => bounds,
    getOpacity: () => opacity,
    setOpacity: vi.fn((value: number) => {
      opacity = value;
    }),
    setBounds: vi.fn((b: Rect) => {
      bounds = b;
    }),
  };
  const onOpacity = vi.fn();
  const onClickThrough = vi.fn();
  const onCapture = vi.fn();
  const keys = registerWindowKeys(
    win,
    registry,
    () => area,
    { ...DEFAULT_KEYMAP },
    onOpacity,
    onClickThrough,
    { onToggleCaptureVisibility: onCapture, enabled: opts.enabled ?? {} },
  );
  return {
    onCapture,
    callbacks,
    registry,
    win,
    keys,
    onOpacity,
    onClickThrough,
    get bounds() {
      return bounds;
    },
  };
}

describe('window keys', () => {
  it('registers every window key from the key map', () => {
    const { callbacks } = setup();
    for (const key of [
      'moveToCorner',
      'cycleSize',
      'nudgeLeft',
      'nudgeRight',
      'nudgeUp',
      'nudgeDown',
      'opacityUp',
      'opacityDown',
      'toggleClickThrough',
    ] as const) {
      expect(callbacks.has(DEFAULT_KEYMAP[key])).toBe(true);
    }
  });

  it('passes the scroll keys on to the browser', () => {
    const callbacks = new Map<string, () => void>();
    const onBrowserScroll = vi.fn();
    registerWindowKeys(
      {} as never,
      { register: (key, run) => Boolean(callbacks.set(key, run)), unregister: vi.fn() },
      (area) => area,
      DEFAULT_KEYMAP,
      undefined,
      undefined,
      { onBrowserScroll },
    );
    callbacks.get(DEFAULT_KEYMAP.browserScrollUp)?.();
    callbacks.get(DEFAULT_KEYMAP.browserScrollDown)?.();
    expect(onBrowserScroll.mock.calls).toEqual([['up'], ['down']]);
  });

  it('moves the window when its key is pressed', () => {
    const t = setup();
    t.callbacks.get(DEFAULT_KEYMAP.nudgeRight)?.();
    expect(t.bounds.x).toBe(140);
    t.callbacks.get(DEFAULT_KEYMAP.cycleSize)?.();
    expect(t.bounds.width).toBe(960);
  });

  it('makes the window more transparent or more solid and reports the new value', () => {
    const t = setup();
    t.callbacks.get(DEFAULT_KEYMAP.opacityDown)?.();
    t.callbacks.get(DEFAULT_KEYMAP.opacityDown)?.();
    expect(t.win.setOpacity).toHaveBeenLastCalledWith(0.8);
    t.callbacks.get(DEFAULT_KEYMAP.opacityUp)?.();
    expect(t.win.setOpacity).toHaveBeenLastCalledWith(0.9);
    expect(t.onOpacity).toHaveBeenLastCalledWith(0.9);
  });

  it('the click-through key works in every state, so it can always be turned off', () => {
    for (const opts of [{}, { visible: false }, { minimized: true }]) {
      const t = setup(opts);
      expect(t.keys.isBound('toggleClickThrough')).toBe(true);
      t.callbacks.get(DEFAULT_KEYMAP.toggleClickThrough)?.();
      expect(t.onClickThrough).toHaveBeenCalledOnce();
    }
  });

  it('reports a click-through key that another app owns as not bound', () => {
    const t = setup({ taken: [DEFAULT_KEYMAP.toggleClickThrough] });
    expect(t.keys.isBound('toggleClickThrough')).toBe(false);
  });

  it('does nothing while the window is hidden or minimized', () => {
    for (const opts of [{ visible: false }, { minimized: true }]) {
      const t = setup(opts);
      t.callbacks.get(DEFAULT_KEYMAP.nudgeRight)?.();
      t.callbacks.get(DEFAULT_KEYMAP.opacityDown)?.();
      expect(t.win.setBounds).not.toHaveBeenCalled();
      expect(t.win.setOpacity).not.toHaveBeenCalled();
    }
  });

  it('skips a key another app owns instead of failing', () => {
    const t = setup({ taken: [DEFAULT_KEYMAP.moveToCorner] });
    expect(t.callbacks.has(DEFAULT_KEYMAP.moveToCorner)).toBe(false);
    expect(t.callbacks.has(DEFAULT_KEYMAP.cycleSize)).toBe(true);
  });

  it('rebinds, and restores the old key when the new one is taken', () => {
    const t = setup({ taken: ['Alt+Q'] });
    expect(t.keys.rebind('nudgeLeft', 'Alt+J')).toBe(true);
    expect(t.callbacks.has(DEFAULT_KEYMAP.nudgeLeft)).toBe(false);
    expect(t.callbacks.has('Alt+J')).toBe(true);
    expect(t.keys.rebind('nudgeLeft', 'Alt+Q')).toBe(false);
    expect(t.callbacks.has('Alt+J')).toBe(true); // old key restored
  });

  it('registers keys again after sleep, including one that another app held before', () => {
    const taken = ['Control+Alt+C'];
    const t = setup({ taken });
    expect(t.callbacks.has('Control+Alt+C')).toBe(false);
    taken.length = 0; // the other app let go
    t.keys.reregister();
    expect(t.callbacks.has('Control+Alt+C')).toBe(true);
    expect(t.callbacks.has(DEFAULT_KEYMAP.cycleSize)).toBe(true);
  });

  it('re-registers the key the user chose, not the default', () => {
    const t = setup();
    t.keys.rebind('nudgeLeft', 'Alt+J');
    t.keys.reregister();
    expect(t.callbacks.has('Alt+J')).toBe(true);
    expect(t.callbacks.has(DEFAULT_KEYMAP.nudgeLeft)).toBe(false);
  });

  it('does not register a disabled mapping and does not conflict on it', () => {
    const taken = [DEFAULT_KEYMAP.toggleCaptureVisibility];
    const t = setup({ taken, enabled: { toggleCaptureVisibility: false } });
    expect(t.callbacks.has(DEFAULT_KEYMAP.toggleCaptureVisibility)).toBe(false);
    t.keys.reregister(); // stays off
    expect(t.registry.register).not.toHaveBeenCalledWith(
      DEFAULT_KEYMAP.toggleCaptureVisibility,
      expect.anything(),
    );
  });

  it('registers the capture key when enabled and calls its handler', () => {
    const t = setup({ enabled: { toggleCaptureVisibility: false } });
    expect(t.keys.setEnabled('toggleCaptureVisibility', true)).toBe(true);
    expect(t.keys.isBound('toggleCaptureVisibility')).toBe(true);
    t.callbacks.get(DEFAULT_KEYMAP.toggleCaptureVisibility)?.();
    expect(t.onCapture).toHaveBeenCalledOnce();
  });

  it('frees the key when a mapping is disabled and keeps it off across reregister', () => {
    const t = setup();
    t.keys.setEnabled('nudgeLeft', false);
    expect(t.callbacks.has(DEFAULT_KEYMAP.nudgeLeft)).toBe(false);
    expect(t.keys.isBound('nudgeLeft')).toBe(false);
    t.keys.reregister();
    expect(t.callbacks.has(DEFAULT_KEYMAP.nudgeLeft)).toBe(false);
  });

  it('enabling fails and the mapping stays off when another app owns the key', () => {
    const t = setup({ taken: [DEFAULT_KEYMAP.toggleCaptureVisibility] });
    t.keys.setEnabled('toggleCaptureVisibility', false);
    expect(t.keys.setEnabled('toggleCaptureVisibility', true)).toBe(false);
    expect(t.keys.isBound('toggleCaptureVisibility')).toBe(false);
  });

  it('rebinding a disabled mapping uses the new key when it is enabled later', () => {
    const t = setup({ enabled: { nudgeLeft: false } });
    expect(t.keys.rebind('nudgeLeft', 'Alt+J')).toBe(true);
    expect(t.callbacks.has('Alt+J')).toBe(false);
    t.keys.setEnabled('nudgeLeft', true);
    expect(t.callbacks.has('Alt+J')).toBe(true);
  });

  it('frees all keys on unregister', () => {
    const t = setup();
    t.keys.unregister();
    expect(t.callbacks.size).toBe(0);
  });

  it('moves and fades the browser window together with the main one', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 };
    const fake = (at: Rect) => {
      const one = {
        at,
        minimized: false,
        isVisible: () => true,
        isMinimized: () => one.minimized,
        getBounds: () => one.at,
        setBounds: (b: Rect) => void (one.at = b),
        getOpacity: () => 1,
        setOpacity: vi.fn(),
      };
      return one;
    };
    const main = fake({ x: 100, y: 100, width: 640, height: 420 });
    const other = fake({ x: 800, y: 100, width: 520, height: 640 });
    const callbacks = new Map<string, () => void>();
    const onOtherMoved = vi.fn();
    registerWindowKeys(
      main,
      { register: (key, run) => Boolean(callbacks.set(key, run)), unregister: vi.fn() },
      () => area,
      DEFAULT_KEYMAP,
      undefined,
      undefined,
      { other: () => other, onOtherMoved },
    );
    const press = (action: 'nudgeRight' | 'moveToCorner' | 'cycleSize') =>
      callbacks.get(DEFAULT_KEYMAP[action])?.();
    press('nudgeRight');
    expect([main.at.x, other.at.x]).toEqual([140, 840]);
    expect(onOtherMoved).toHaveBeenCalledTimes(1);
    press('cycleSize'); // only the main window has preset sizes
    expect([main.at.width, other.at.width]).toEqual([960, 520]);
    press('moveToCorner'); // the other keeps its place beside it, inside the screen
    expect(main.at.x).toBe(1920 - 960 - 16);
    expect(other.at.x).toBe(1920 - 520);
    main.minimized = true;
    const still = main.at;
    press('nudgeRight');
    expect(main.at).toBe(still);
    expect(other.at.x).toBe(1920 - 520 + 40);
  });
});
