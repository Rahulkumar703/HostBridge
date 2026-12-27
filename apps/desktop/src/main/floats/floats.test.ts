import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FLOAT_PREFS, type FloatPrefs } from '@hostbridge/shared';
import { CAPTIONS_IDLE_MS, createFloats, HINT_MS } from './floats';

type Handler = (...a: unknown[]) => void;
const AREA = { x: 0, y: 0, width: 1000, height: 800 };

function events() {
  const handlers: Record<string, Handler[]> = {};
  const on = (name: string, fn: Handler) => (handlers[name] ??= []).push(fn);
  return {
    on,
    once: on,
    emit: (name: string, ...args: unknown[]) => handlers[name]?.forEach((fn) => fn(...args)),
  };
}

function fakeWindow(bounds = { x: 0, y: 0, width: 100, height: 100 }) {
  let at = bounds;
  let visible = false;
  let destroyed = false;
  const calls: string[] = [];
  const self = {
    ...events(),
    calls,
    webContents: {
      ...events(),
      executeJavaScript: vi.fn(async (code: string) => (code ? 60 : 0)),
      send: vi.fn(),
    },
    isVisible: () => visible,
    isDestroyed: () => destroyed,
    isMinimized: vi.fn(() => false),
    isFullScreen: () => false,
    isMaximized: () => false,
    isAlwaysOnTop: vi.fn(() => true),
    getBounds: () => at,
    setBounds: vi.fn((next: typeof at) => (at = next)),
    setContentProtection: vi.fn((on: boolean) => calls.push(`protect ${String(on)}`)),
    setAlwaysOnTop: vi.fn(),
    setIgnoreMouseEvents: vi.fn(),
    setOpacity: vi.fn(),
    getOpacity: () => 0.7,
    removeMenu: vi.fn(),
    show() {
      visible = true;
      calls.push('show');
      self.emit('show');
    },
    showInactive: () => self.show(),
    hide: () => (visible = false),
    destroy: vi.fn(() => (destroyed = true)),
  };
  return self;
}

function setup(prefs: Partial<FloatPrefs> = {}) {
  const win = fakeWindow();
  win.show();
  const made: ReturnType<typeof fakeWindow>[] = [];
  const make = (bounds: typeof AREA) => {
    const float = fakeWindow(bounds);
    made.push(float);
    return float as never;
  };
  let hidden = true;
  let heard: (on: boolean) => void = () => undefined;
  const setHidden = (on: boolean) => {
    hidden = on;
    heard(on);
  };
  const deps = {
    captureVisibility: {
      get: () => hidden,
      subscribe: (listener: (on: boolean) => void) => {
        heard = listener;
        return () => undefined;
      },
    },
    win: win as never,
    createBrowserWindow: vi.fn(make),
    createCaptionsWindow: vi.fn(make),
    workAreaFor: () => AREA,
    mainWantsTop: vi.fn(() => true),
    clickThroughKey: () => 'Control+Alt+T',
    prefs: { ...DEFAULT_FLOAT_PREFS, ...prefs },
    savePrefs: vi.fn(),
    places: { browser: null, captions: null },
    savePlaces: vi.fn(),
    onPrefs: vi.fn(),
    log: vi.fn(),
  };
  const floats = createFloats(deps);
  const last = () => made.at(-1) as ReturnType<typeof fakeWindow>;
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const load = async () => {
    last().webContents.emit('did-finish-load');
    await settle();
  };
  return { floats, deps, win, made, last, load, settle, setHidden };
}
const row = (text: string) => [{ name: '', tone: 0, text }];

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('detached subtitles', () => {
  it('makes nothing while the setting is off', () => {
    const t = setup();
    t.floats.setCaptions(row('hello'));
    expect(t.made).toHaveLength(0);
  });

  it('is hidden from capture before it first shows, and grows upwards from the bottom', async () => {
    const t = setup({ captions: true });
    t.floats.setCaptions(row('hello'));
    expect(t.last().isVisible()).toBe(false);
    await t.load();
    expect(t.last().calls.slice(0, 2)).toEqual(['protect true', 'show']);
    expect(t.last().getBounds()).toEqual({ x: 140, y: 716, width: 720, height: 60 });
    expect(t.last().webContents.executeJavaScript.mock.calls[0]?.[0]).toContain('"hello"');
  });

  it('shows a hint when switched on, hides with no words, and closes after a long silence', async () => {
    const t = setup();
    t.floats.setPrefs({ captions: true });
    await t.load();
    expect(t.last().isVisible()).toBe(true);
    await vi.advanceTimersByTimeAsync(HINT_MS);
    expect(t.last().isVisible()).toBe(false);
    await vi.advanceTimersByTimeAsync(CAPTIONS_IDLE_MS);
    expect(t.last().destroy).toHaveBeenCalled();
    t.floats.setCaptions(row('again'));
    expect(t.made).toHaveLength(2);
  });

  it('shows while the main window is minimized, not while it is hidden', async () => {
    const t = setup({ captions: true });
    t.win.hide();
    t.floats.setCaptions(row('one'));
    await t.load();
    expect(t.last().isVisible()).toBe(false);
    t.win.isMinimized.mockReturnValue(true);
    t.floats.setCaptions(row('two'));
    await t.settle();
    expect(t.last().isVisible()).toBe(true);
  });

  it('goes back into HostBridge with its button, and the choice is saved', async () => {
    const t = setup({ captions: true });
    t.floats.setCaptions(row('hello'));
    await t.load();
    t.last().webContents.emit('did-navigate-in-page', {}, 'app://x/captions.html?window#move-1');
    expect(t.last().destroy).toHaveBeenCalled();
    expect(t.deps.savePrefs).toHaveBeenLastCalledWith(expect.objectContaining({ captions: false }));
    expect(t.deps.onPrefs).toHaveBeenLastCalledWith(expect.objectContaining({ captions: false }));
  });

  it('remembers where it was dragged', async () => {
    const t = setup({ captions: true });
    t.floats.setCaptions(row('one'));
    await t.load();
    t.last().setBounds({ x: 10, y: 100, width: 720, height: 60 });
    t.last().emit('moved');
    expect(t.deps.savePlaces).toHaveBeenLastCalledWith({
      browser: null,
      captions: { x: 10, bottom: 160 },
    });
  });

  it('goes when the app page reloads or the main window closes', async () => {
    const t = setup({ captions: true });
    t.floats.setCaptions(row('one'));
    await t.load();
    t.win.webContents.emit('did-start-loading');
    await t.settle();
    expect(t.last().isVisible()).toBe(false);
    t.win.emit('closed');
    expect(t.last().destroy).toHaveBeenCalled();
  });
});

describe('the browser window', () => {
  it('is hidden from or seen in screen share with the main window, and out of a screenshot', () => {
    const t = setup({ captions: true });
    t.floats.setCaptions([{ name: 'A', tone: 0, text: 'words' }]);
    const captions = t.last();
    t.floats.openBrowser(vi.fn());
    const browser = t.last();
    browser.emit('ready-to-show');
    expect(browser.calls.slice(0, 2)).toEqual(['protect true', 'show']);
    const both = () => [captions.calls.at(-1), browser.calls.at(-1)];
    t.setHidden(false);
    expect(both()).toEqual(['protect false', 'protect false']);
    expect(browser.webContents.send.mock.lastCall?.[1]).toMatchObject({ hidden: false });
    t.floats.hideFromCapture(true);
    expect(both()).toEqual(['protect true', 'protect true']);
    t.floats.hideFromCapture(false);
    expect(both()).toEqual(['protect false', 'protect false']);
    t.setHidden(true);
    expect(both()).toEqual(['protect true', 'protect true']);
  });

  it('hides and shows with the main window, and lets clicks through with it', () => {
    const t = setup();
    t.floats.openBrowser(vi.fn());
    t.last().emit('ready-to-show');
    t.win.emit('hide');
    expect(t.last().isVisible()).toBe(false);
    t.win.emit('show');
    expect(t.last().isVisible()).toBe(true);
    t.floats.setClickThrough(true);
    expect(t.last().setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
  });

  it('is on top only while the main window is; captions make way for a snip only', () => {
    const t = setup({ captions: true });
    t.floats.setCaptions([{ name: 'A', tone: 0, text: 'words' }]);
    const captions = t.last();
    t.floats.openBrowser(vi.fn());
    const browser = t.last();
    const both = () => [captions, browser].map((w) => w.setAlwaysOnTop.mock.lastCall?.[0]);
    expect(both()).toEqual([true, true]);
    t.win.emit('always-on-top-changed', {}, false); // a snip
    expect(both()).toEqual([false, false]);
    t.deps.mainWantsTop.mockReturnValue(false); // switched off by the person
    t.win.emit('always-on-top-changed', {}, false);
    expect(both()).toEqual([true, false]);
    t.win.emit('always-on-top-changed', {}, true);
    expect(both()).toEqual([true, true]);
  });

  it('asks first when closed with Alt+F4: the website has to leave it before', () => {
    const t = setup();
    const onClose = vi.fn();
    t.floats.openBrowser(onClose);
    const event = { preventDefault: vi.fn() };
    t.last().emit('close', event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('tells the browser window what is live and whether it is hidden from screen share', () => {
    const t = setup();
    t.floats.openBrowser(() => undefined);
    const last = () => t.last().webContents.send.mock.lastCall;
    t.floats.setLive({ mic: true, camera: false, sharing: false });
    expect(last()).toEqual([
      'floats:indicators',
      {
        mic: true,
        camera: false,
        sharing: false,
        hidden: true,
        plainPanels: true,
        clickThroughKey: null,
      },
    ]);
    t.floats.setClickThrough(true);
    expect(last()?.[1]).toMatchObject({ clickThroughKey: 'Control+Alt+T' });
    // As see-through as the main window, at once and later.
    expect(t.last().setOpacity).toHaveBeenLastCalledWith(0.7);
    t.floats.setOpacity(0.5);
    expect(t.last().setOpacity).toHaveBeenLastCalledWith(0.5);
    t.floats.setPrefs({ plainPanels: false });
    expect(last()?.[1]).toMatchObject({ mic: true, plainPanels: false });
    expect(t.floats.getIndicators()).toMatchObject({ mic: true, plainPanels: false });
  });
});
