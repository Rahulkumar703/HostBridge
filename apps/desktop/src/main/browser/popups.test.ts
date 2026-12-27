import { describe, expect, it, vi } from 'vitest';
import { createBrowserPopups, popupTitle } from './popups';

type Handler = (...a: unknown[]) => void;

function setup(visible = true) {
  const log = vi.fn();
  const events: Record<string, Handler> = {};
  const state = { visible, protected: true, onTop: true, opacity: 0.6 };
  let protect: (hidden: boolean) => void = () => undefined;
  const win = {
    isVisible: () => state.visible,
    isAlwaysOnTop: () => state.onTop,
    getOpacity: () => state.opacity,
    on: (name: string, fn: Handler) => (events[name] = fn),
  };
  const popups = createBrowserPopups({
    win: win as never,
    contentProtected: () => state.protected,
    subscribeContentProtection: (fn) => (protect = fn),
    isPackaged: true,
    isBrowserContents: (contents) => (contents as unknown as { browser: boolean }).browser,
    log,
  });
  return { popups, events, state, log, protect: (on: boolean) => protect(on) };
}

function fakePopup(browser = true) {
  const calls: string[] = [];
  const titles: string[] = [];
  const events: Record<string, Handler> = {};
  const record =
    (name: string) =>
    (...args: unknown[]) =>
      calls.push(`${name}:${args.join(',')}`);
  const popup = {
    isDestroyed: () => false,
    setContentProtection: record('protect'),
    setAlwaysOnTop: record('top'),
    setOpacity: record('opacity'),
    removeMenu: vi.fn(),
    show: record('show'),
    showInactive: record('showInactive'),
    hide: record('hide'),
    destroy: vi.fn(() => events['closed']?.()),
    setTitle: (title: string) => titles.push(title),
    on: (name: string, fn: Handler) => (events[name] = fn),
    webContents: { browser, on: (name: string, fn: Handler) => (events[name] = fn) },
  };
  return { popup, calls, titles, events };
}

describe('browser pop-ups', () => {
  it('copies the window state BEFORE showing', () => {
    const { popups } = setup();
    const { popup, calls } = fakePopup();
    popups.adopt(popup as never, 'https://a.example/');
    expect(calls).toEqual(['protect:true', 'top:true,screen-saver', 'opacity:0.6', 'show:']);
    expect(popups.options()).toMatchObject({ show: false, fullscreen: false, kiosk: false });
  });

  it('stays hidden while the window is hidden, then hides and shows with it', () => {
    const { popups, events, state, protect } = setup(false);
    const { popup, calls } = fakePopup();
    popups.adopt(popup as never, 'https://a.example/');
    expect(calls).not.toContain('show:');
    events['show']?.();
    expect(calls.at(-1)).toBe('showInactive:');
    events['hide']?.();
    expect(calls.at(-1)).toBe('hide:');
    state.protected = false;
    protect(false);
    expect(calls.at(-1)).toBe('protect:false');
    events['always-on-top-changed']?.({}, false);
    expect(calls.at(-1)).toBe('top:false');
    expect(state.visible).toBe(false);
  });

  it('is made in the browser session, and destroyed at once if it is not', () => {
    const { popups, log } = setup();
    expect(popups.options().webPreferences).toMatchObject({ partition: 'persist:hb-browser' });
    const { popup, calls } = fakePopup(false);
    popups.adopt(popup as never, 'https://a.example/');
    expect(popup.destroy).toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(popups.count()).toBe(0);
    expect(log).toHaveBeenCalledWith('popup-rejected');
  });

  it('shows where it is, not what the page calls itself', () => {
    const { popups } = setup();
    const { popup, titles, events } = fakePopup();
    popups.adopt(popup as never, 'about:blank');
    const title = { preventDefault: vi.fn() };
    events['page-title-updated']?.(title, 'Your bank');
    expect(title.preventDefault).toHaveBeenCalled();
    events['did-navigate']?.({}, 'https://b\u00fccher.example/login');
    expect(titles).toEqual(['Empty page', 'xn--bcher-kva.example']);
    expect(popupTitle('http://127.0.0.1:81/x')).toBe('Not secure - 127.0.0.1:81');
    expect(popupTitle('')).toBe('Empty page');
    const long = popupTitle(`https://accounts.google.com.${'a'.repeat(60)}.evil.example/`);
    expect(long).toHaveLength(60);
    expect(long.endsWith('.evil.example')).toBe(true);
  });

  it('counts and closes them', () => {
    const { popups, events } = setup();
    const first = fakePopup().popup;
    const second = fakePopup().popup;
    popups.adopt(first as never, '');
    popups.adopt(second as never, '');
    expect(popups.count()).toBe(2);
    popups.closeAll();
    expect(popups.count()).toBe(0);
    expect(first.destroy).toHaveBeenCalled();
    events['closed']?.();
  });
});
