import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BROWSER_IPC,
  type BrowserState,
  CLOSED_BROWSER_STATE,
  DEFAULT_BROWSER_PREFS,
  DEFAULT_KEY_ENABLED,
  DEFAULT_KEYMAP,
  FLOAT_BROWSER_IPC,
} from '@hostbridge/shared';
import { CHAT_WORLD_ID, FOLLOW_RESULT_SCRIPT } from './chat-adapter';
import { createBrowserController, STATE_PUSH_MS, type PastingPort } from './controller';
import { EXIT_WORLD_ID } from './full-screen';
import { BOX_GRACE_MS, MAX_WAIT_MS, QUIET_MS } from './paste';

type Handler = (...a: unknown[]) => void;

function emitter() {
  const handlers: Record<string, Handler[]> = {};
  return {
    on: (name: string, fn: Handler) => (handlers[name] ??= []).push(fn),
    emit: (name: string, ...args: unknown[]) => handlers[name]?.forEach((fn) => fn(...args)),
  };
}

function fakeView() {
  let url = '';
  let destroyed = false;
  const contents = {
    ...emitter(),
    title: 'Title',
    getURL: () => url,
    getTitle: () => contents.title,
    isLoading: () => false,
    isLoadingMainFrame: vi.fn(() => false),
    isFocused: () => false,
    isDestroyed: () => destroyed,
    loadURL: vi.fn((next: string) => {
      url = next;
      contents.emit('did-navigate', {}, next);
      return Promise.resolve();
    }),
    close: vi.fn(() => (destroyed = true)),
    reload: vi.fn(),
    stop: vi.fn(),
    setAudioMuted: vi.fn(),
    focus: vi.fn(),
    sendInputEvent: vi.fn(),
    executeJavaScript: vi.fn(() => Promise.resolve()),
    executeJavaScriptInIsolatedWorld: vi.fn(
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      (world: number, scripts: { code: string }[]): Promise<unknown> => Promise.resolve('ok'),
    ),
    navigationHistory: {
      canGoBack: vi.fn(() => true),
      canGoForward: () => false,
      goBack: vi.fn(),
      goForward: vi.fn(),
    },
  };
  return {
    webContents: contents,
    setVisible: vi.fn(),
    setBounds: vi.fn(),
    getBounds: () => ({ x: 20, y: 60, width: 400, height: 300 }),
    setBorderRadius: vi.fn(),
    setBackgroundColor: vi.fn(),
  };
}

function setup(keepLoaded = false, homeUrl: string | null = 'https://home.example/') {
  const views: ReturnType<typeof fakeView>[] = [];
  const sent: [string, unknown][] = [];
  const page = { ...emitter(), focus: vi.fn(), send: (c: string, p: unknown) => sent.push([c, p]) };
  const winEvents = emitter();
  const full = { screen: false, maximized: false };
  const captionViews: ReturnType<typeof fakeView>[] = [];
  const win = {
    isFullScreen: () => full.screen,
    setFullScreen: vi.fn((on: boolean) => (full.screen = on)),
    isMaximized: () => full.maximized,
    maximize: vi.fn(() => (full.maximized = true)),
    on: winEvents.on,
    emit: winEvents.emit,
    webContents: page,
    contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
    getContentBounds: () => ({ x: 100, y: 100, width: 800, height: 600 }),
    isDestroyed: () => false,
    isFocused: () => true,
    isVisible: vi.fn(() => true),
    isMinimized: () => false,
  };
  const float = {
    ...win,
    webContents: { ...emitter(), focus: vi.fn(), send: vi.fn() },
    contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
    getContentBounds: () => ({ x: 0, y: 0, width: 500, height: 400 }),
  };
  const deps = {
    win: win as never,
    createView: () => {
      const view = fakeView();
      views.push(view);
      return view as never;
    },
    clearSessionData: vi.fn(() => Promise.resolve()),
    homeUrl,
    createCaptionsView: () => {
      const view = fakeView();
      captionViews.push(view);
      return view as never;
    },
    captionsUrl: 'app://hostbridge/captions.html',
    detachCaptions: vi.fn(),
    testChatOrigin: null,
    getKeymap: () => ({ ...DEFAULT_KEYMAP }),
    getKeyEnabled: () => ({ ...DEFAULT_KEY_ENABLED }),
    closePopups: vi.fn(),
    takePicture: vi.fn((): Promise<string | null> => Promise.resolve('cGlj')),
    openFloat: vi.fn(() => float as never),
    loadFloat: vi.fn(),
    closeFloat: vi.fn(),
    detached: false,
    prefs: { ...DEFAULT_BROWSER_PREFS, keepLoaded },
    savePrefs: vi.fn(),
    log: vi.fn(),
    resetLog: vi.fn(),
  };
  const browser = createBrowserController(deps);
  const view = () => {
    const last = views.at(-1);
    if (!last) throw new Error('no view');
    return last;
  };
  return { browser, deps, win, float, page, views, view, sent, full, captionViews };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('browser controller', () => {
  describe('its own window (ADR-0039)', () => {
    const RECT = { x: 4, y: 40, width: 900, height: 300 };

    it('moves the same website there and back, and only the window it is in places it', () => {
      const t = setup();
      t.browser.open();
      t.browser.setBounds({ x: 20, y: 60, width: 400, height: 300 });
      const site = t.view();
      t.browser.setDetached(true);
      expect(t.win.contentView.removeChildView).toHaveBeenCalledWith(site);
      expect(t.float.contentView.addChildView).toHaveBeenCalledWith(site);
      expect(t.deps.loadFloat).toHaveBeenCalledTimes(1);
      expect(t.browser.getState().detached).toBe(true);
      expect(t.browser.isViewVisible()).toBe(false); // until that window's page says where

      t.browser.setBounds(null); // the app page takes its box away: no longer its business
      t.browser.setBounds(RECT, t.float as never);
      expect(site.setBounds).toHaveBeenLastCalledWith({ ...RECT, width: 496 });
      expect(t.browser.isViewVisible()).toBe(true);
      t.browser.setBounds(null);
      expect(t.browser.isViewVisible()).toBe(true);
      expect(t.float.webContents.send).toHaveBeenCalledWith(
        BROWSER_IPC.state,
        expect.objectContaining({ detached: true }),
      );

      t.browser.setDetached(false);
      expect(t.win.contentView.addChildView).toHaveBeenLastCalledWith(site);
      expect(t.deps.closeFloat).toHaveBeenCalledTimes(1);
      expect(t.browser.getState().detached).toBe(false);
      expect(t.views).toHaveLength(1);
      expect(site.webContents.loadURL).toHaveBeenCalledTimes(1);
    });

    it('opens there next time, and closing takes the window away', () => {
      const t = setup(true);
      t.browser.setDetached(true);
      expect(t.deps.openFloat).not.toHaveBeenCalled();
      t.browser.open();
      const site = t.view();
      expect(t.float.contentView.addChildView).toHaveBeenCalledWith(site);
      t.browser.close();
      expect(t.deps.closeFloat).toHaveBeenCalledTimes(1);
      expect(t.win.contentView.addChildView).toHaveBeenLastCalledWith(site); // kept loaded
      expect(site.webContents.close).not.toHaveBeenCalled();
    });

    it('the lock key locks that window; the other keys still belong to the call', () => {
      const t = setup();
      t.browser.setDetached(true);
      t.browser.open();
      const press = (accelerator: string) => {
        const parts = accelerator.split('+');
        const key = parts.at(-1) as string;
        t.view().webContents.emit(
          'before-input-event',
          { preventDefault: vi.fn() },
          {
            type: 'keyDown',
            key: key.toLowerCase(),
            code: `Key${key.toUpperCase()}`,
            control: parts.includes('Control'),
            shift: parts.includes('Shift'),
            alt: parts.includes('Alt'),
            meta: false,
            isAutoRepeat: false,
          },
        );
      };
      press(DEFAULT_KEYMAP.toggleLock);
      expect(t.float.webContents.send).toHaveBeenCalledWith(FLOAT_BROWSER_IPC.toggleLock);
      press(DEFAULT_KEYMAP.toggleMicrophone);
      expect(t.sent).toContainEqual([BROWSER_IPC.shortcut, 'toggleMicrophone']);
      expect(t.sent).not.toContainEqual([BROWSER_IPC.shortcut, 'toggleLock']);
    });
  });

  describe('screenshot to ChatGPT', () => {
    function onChat(answer: unknown = 'ok') {
      const t = setup();
      t.browser.open();
      t.browser.setBounds({ x: 20, y: 60, width: 400, height: 300 });
      t.browser.navigate('https://chatgpt.com/');
      const run = t.view().webContents.executeJavaScriptInIsolatedWorld;
      run.mockImplementation(() => Promise.resolve(answer));
      const notes = () =>
        t.sent
          .filter(([channel]) => channel === BROWSER_IPC.state)
          .map(([, state]) => (state as BrowserState).screenshot);
      return { ...t, run, notes };
    }

    it('sends one picture to the page and says so for a moment', async () => {
      const t = onChat();
      const first = t.browser.sendScreen();
      await t.browser.sendScreen(); // pressed twice: once is enough
      await first;
      expect(t.deps.takePicture).toHaveBeenCalledTimes(1);
      const [world, [script]] = t.run.mock.calls[0] as [number, { code: string }[]];
      expect(world).toBe(CHAT_WORLD_ID);
      expect(script?.code).toContain('"picture":"cGlj"');
      expect(t.browser.getState().screenshot).toBe('sent');
      vi.advanceTimersByTime(5000);
      expect(t.notes().slice(-3)).toEqual(['sending', 'sent', null]);
    });

    it.each([
      ['added', 'added'],
      ['not-attached', 'failed'],
      ['words from the page', 'failed'],
    ])('answers %s with %s', async (answer, status) => {
      const t = onChat(answer);
      await t.browser.sendScreen();
      expect(t.browser.getState().screenshot).toBe(status);
      expect(JSON.stringify(t.deps.log.mock.calls)).not.toContain('words from the page');
    });

    it('takes no picture on another site, while hidden or while closed', async () => {
      const t = onChat();
      t.win.isVisible.mockReturnValue(false);
      await t.browser.sendScreen();
      t.win.isVisible.mockReturnValue(true);
      t.browser.navigate('https://chatgpt.com.example/');
      await t.browser.sendScreen();
      t.browser.close();
      await t.browser.sendScreen();
      expect(t.browser.getState().screenshot).toBe('no-chat');
      expect(t.deps.takePicture).not.toHaveBeenCalled();
      expect(t.run).not.toHaveBeenCalled();
    });

    it('does not give the picture to a page that was opened meanwhile', async () => {
      const t = onChat();
      t.deps.takePicture.mockImplementation(() => {
        t.browser.navigate('https://elsewhere.example/');
        return Promise.resolve('cGlj');
      });
      await t.browser.sendScreen();
      expect(t.run).not.toHaveBeenCalled();
      expect(t.browser.getState().screenshot).toBe('failed');
    });
  });

  it('scrolls the website by keys only while it is on screen', () => {
    const { browser, view, win } = setup();
    browser.scroll('down'); // closed
    browser.open();
    browser.scroll('down'); // no place on screen yet
    const { sendInputEvent } = view().webContents;
    expect(sendInputEvent).not.toHaveBeenCalled();
    browser.setBounds({ x: 20, y: 60, width: 400, height: 300 });
    browser.scroll('down');
    browser.scroll('up');
    expect(sendInputEvent.mock.calls).toMatchObject([
      [{ type: 'mouseWheel', x: 200, y: 150, deltaY: -120 }],
      [{ type: 'mouseWheel', x: 200, y: 150, deltaY: 120 }],
    ]);
    win.isVisible.mockReturnValue(false);
    browser.scroll('down');
    expect(sendInputEvent).toHaveBeenCalledTimes(2);
  });

  it('makes nothing until first opened, and a loading app page changes nothing', () => {
    const { browser, page, views, sent } = setup();
    page.emit('did-start-loading');
    expect(views).toHaveLength(0);
    expect(sent).toEqual([]);
    expect(browser.getState()).toEqual(CLOSED_BROWSER_STATE);
  });

  it('opens hidden on the home page and shows at clamped bounds', () => {
    const { browser, view, win } = setup();
    expect(browser.open()).toMatchObject({ open: true, url: 'https://home.example/' });
    expect(win.contentView.addChildView).toHaveBeenCalledTimes(1);
    expect(view().setVisible).toHaveBeenLastCalledWith(false);
    browser.setBounds({ x: 10, y: 50, width: 5000, height: 5000 });
    expect(view().setBounds).toHaveBeenLastCalledWith({ x: 10, y: 50, width: 790, height: 550 });
    expect(view().setVisible).toHaveBeenLastCalledWith(true);
    for (const hidden of [null, { x: 0, y: 0, width: 0, height: 10 }]) {
      browser.setBounds(hidden);
      expect(view().setVisible).toHaveBeenLastCalledWith(false);
    }
  });

  it('closes the view and its contents, and reopens the last address', () => {
    const { browser, view, views, win, page, deps } = setup();
    browser.open();
    browser.navigate('example.com/a');
    const first = view();
    browser.close();
    expect(first.webContents.close).toHaveBeenCalled();
    expect(win.contentView.removeChildView).toHaveBeenCalledWith(first);
    expect(deps.closePopups).toHaveBeenCalled();
    expect(page.focus).toHaveBeenCalled();
    expect(browser.open().url).toBe('https://example.com/a');
    expect(views).toHaveLength(2);
  });

  it('keeps the view when asked, until that is switched off', () => {
    const { browser, view, views, deps } = setup(true);
    browser.open();
    browser.close();
    expect(view().webContents.close).not.toHaveBeenCalled();
    expect(browser.getState()).toEqual(CLOSED_BROWSER_STATE);
    browser.open();
    expect(views).toHaveLength(1);
    browser.close();
    browser.setPrefs({ keepLoaded: false });
    expect(deps.savePrefs).toHaveBeenCalledWith(DEFAULT_BROWSER_PREFS);
    expect(view().webContents.close).toHaveBeenCalled();
  });

  it.each(['did-start-loading', 'render-process-gone'])('closes on app page %s', (name) => {
    const { browser, page, view } = setup();
    browser.open();
    page.emit(name);
    expect(browser.isOpen()).toBe(false);
    expect(view().webContents.close).toHaveBeenCalled();
  });

  it('destroys a kept view when the window closes', () => {
    const { browser, win, view } = setup(true);
    browser.open();
    browser.close();
    win.emit('closed');
    expect(view().webContents.close).toHaveBeenCalled();
  });

  it('refuses a blocked address and does nothing while closed', () => {
    const { browser, view } = setup();
    expect(browser.navigate('example.com')).toBe(false);
    browser.open();
    expect(browser.navigate('file:///c:/x')).toBe(false);
    expect(view().webContents.loadURL).toHaveBeenCalledTimes(1);
  });

  it('runs commands', () => {
    const { browser, view } = setup();
    browser.open();
    const { webContents } = view();
    for (const command of ['back', 'forward', 'reload', 'stop', 'home'] as const) {
      browser.command(command);
    }
    expect(webContents.navigationHistory.goBack).toHaveBeenCalled();
    expect(webContents.navigationHistory.goForward).not.toHaveBeenCalled();
    expect(webContents.reload).toHaveBeenCalled();
    expect(webContents.stop).toHaveBeenCalled();
    expect(webContents.loadURL).toHaveBeenCalledTimes(2);
  });

  it('reports load failures and crashes, but not aborted or sub-frame loads', () => {
    const { browser, view } = setup();
    browser.open();
    const { webContents } = view();
    webContents.emit('did-fail-load', {}, -3, '', '', true);
    webContents.emit('did-fail-load', {}, -105, '', '', false);
    expect(browser.getState().error).toBeNull();
    webContents.emit('did-fail-load', {}, -105, '', '', true);
    expect(browser.getState().error).toBe('load');
    webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
    expect(browser.getState().error).toBeNull();
    webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    expect(browser.getState().error).toBe('crashed');
    browser.command('reload');
    expect(webContents.reload).toHaveBeenCalled();
    expect(browser.getState().error).toBeNull();
  });

  it('sends one shortened state for a burst of events', () => {
    const { browser, view, sent } = setup();
    browser.open();
    vi.advanceTimersByTime(STATE_PUSH_MS);
    sent.length = 0;
    view().webContents.title = 't'.repeat(999);
    for (let i = 0; i < 5; i += 1) view().webContents.emit('page-title-updated');
    vi.advanceTimersByTime(STATE_PUSH_MS);
    expect(sent).toHaveLength(1);
    expect((sent[0]?.[1] as { title: string }).title).toHaveLength(300);
  });

  it('sends only the action name for an in-app key', () => {
    const { browser, view, sent } = setup();
    browser.open();
    sent.length = 0;
    const input = { type: 'keyDown', key: 'd', code: 'KeyD', control: true, alt: false };
    const press = (over: object = {}) => {
      const event = { preventDefault: vi.fn() };
      view().webContents.emit('before-input-event', event, { ...input, shift: false, ...over });
      return event.preventDefault.mock.calls.length;
    };
    expect(press()).toBe(1);
    expect(press({ isAutoRepeat: true })).toBe(1); // still kept from the website
    expect(press({ control: false })).toBe(0);
    expect(press({ type: 'keyUp' })).toBe(0);
    expect(sent).toEqual([[BROWSER_IPC.shortcut, 'toggleMicrophone']]);
  });

  it('clears data without ever having been opened', async () => {
    const { browser, deps, views } = setup();
    await browser.clearData();
    expect(deps.clearSessionData).toHaveBeenCalled();
    expect(views).toHaveLength(0);
  });

  it('clears data and starts again on the home page', async () => {
    const { browser, view, views } = setup();
    browser.open();
    browser.setBounds({ x: 0, y: 0, width: 100, height: 100 });
    browser.navigate('example.com');
    const first = view();
    await browser.clearData();
    expect(first.webContents.close).toHaveBeenCalled();
    expect(views).toHaveLength(2);
    expect(browser.getState().url).toBe('https://home.example/');
    expect(view().setVisible).toHaveBeenLastCalledWith(true);
  });

  it('knows when the website is on screen', () => {
    const { browser, win } = setup();
    browser.open();
    expect(browser.isViewVisible()).toBe(false);
    browser.setBounds({ x: 0, y: 0, width: 10, height: 10 });
    expect(browser.isViewVisible()).toBe(true);
    win.isVisible.mockReturnValueOnce(false);
    expect(browser.isViewVisible()).toBe(false);
    browser.setBounds(null);
    expect(browser.isViewVisible()).toBe(false);
  });

  it('keeps only the time of real input, and only for its own view', () => {
    const { browser, view } = setup();
    browser.open();
    const { webContents } = view();
    expect(browser.permissionFacts(webContents)).toMatchObject({
      ownContents: true,
      inputAt: null,
    });
    expect(browser.permissionFacts({}).ownContents).toBe(false);
    expect(browser.permissionFacts(null).ownContents).toBe(false);
    vi.setSystemTime(1000);
    webContents.emit('before-mouse-event', {}, { type: 'mouseMove' });
    expect(browser.permissionFacts(webContents).inputAt).toBeNull();
    webContents.emit('before-mouse-event', {}, { type: 'mouseDown' });
    expect(browser.permissionFacts(webContents).inputAt).toBe(1000);
    vi.setSystemTime(2000);
    const key = { type: 'keyDown', key: 'x', code: 'KeyX', control: false, alt: false };
    webContents.emit('before-input-event', {}, { ...key, shift: false });
    expect(browser.permissionFacts(webContents).inputAt).toBe(2000);
    browser.close();
    expect(browser.permissionFacts(webContents).inputAt).toBeNull();
  });

  it('mutes a kept website while closed, and starts a new log per opening', () => {
    const { browser, view, deps } = setup(true);
    browser.open();
    browser.close();
    expect(view().webContents.setAudioMuted).toHaveBeenLastCalledWith(true);
    browser.open();
    expect(view().webContents.setAudioMuted).toHaveBeenLastCalledWith(false);
    expect(deps.resetLog).toHaveBeenCalledTimes(2);
  });

  describe('pasting into ChatGPT', () => {
    const on = { pasteNoticeAccepted: true, pasteMode: 'send' } as const;
    const line = { sourceId: 'share:computer', text: 'hello' };
    function pasting() {
      const t = setup(true);
      let sink: Parameters<PastingPort['setPasting']>[0] = null;
      const setPasting = vi.fn((next: typeof sink) => void (sink = next));
      t.browser.connectPasting({ setPasting });
      const say = async () => {
        sink?.onLine(line);
        await vi.advanceTimersByTimeAsync(QUIET_MS);
      };
      // Without the question about scrolling that follows every send (for the log).
      const calls = () =>
        t
          .view()
          .webContents.executeJavaScriptInIsolatedWorld.mock.calls.filter(
            (call) => call[1][0]?.code !== FOLLOW_RESULT_SCRIPT,
          );
      return { ...t, setPasting, say, calls, tapped: () => sink !== null };
    }

    it('refuses a mode before the notice was accepted', () => {
      const { browser, deps } = pasting();
      expect(() => browser.setPrefs({ pasteMode: 'send' })).toThrow();
      expect(deps.savePrefs).not.toHaveBeenCalled();
      expect(browser.setPrefs(on).pasteMode).toBe('send');
      expect(() => browser.setPrefs({ pasteNoticeAccepted: false })).toThrow();
    });

    it('hands no text to a page that is still loading', async () => {
      const t = pasting();
      t.browser.setPrefs(on);
      t.browser.open();
      t.browser.navigate('https://chatgpt.com/');
      t.view().webContents.isLoadingMainFrame.mockReturnValue(true);
      await t.say();
      expect(t.calls()).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(BOX_GRACE_MS + 1000);
      expect(t.calls()).toHaveLength(0);
      expect(t.browser.getState().pasteStatus).toBe('paused');
      t.view().webContents.isLoadingMainFrame.mockReturnValue(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect(t.calls()).toHaveLength(1);
    });

    it('copies lines only while open with a mode on, and pushes mode and status', () => {
      const t = pasting();
      t.browser.setPrefs(on);
      expect(t.tapped()).toBe(false);
      t.browser.open();
      expect(t.tapped()).toBe(true);
      expect(t.browser.getState()).toMatchObject({ pasteMode: 'send', pasteStatus: 'elsewhere' });
      t.browser.navigate('https://chatgpt.com/');
      expect(t.browser.getState().pasteStatus).toBe('ready');
      t.sent.length = 0;
      t.browser.setPrefs({ pasteMode: 'off' });
      expect(t.tapped()).toBe(false);
      expect(t.sent.at(-1)?.[1]).toMatchObject({ pasteMode: 'off', pasteStatus: 'off' });
      t.browser.setPrefs({ pasteMode: 'send' });
      t.browser.close();
      expect(t.tapped()).toBe(false);
      expect(t.setPasting).toHaveBeenCalledTimes(4);
    });

    it('calls the page in a private world, and only on ChatGPT', async () => {
      const t = pasting();
      t.browser.setPrefs(on);
      t.browser.open();
      await t.say(); // the home page of this test is another site
      expect(t.calls()).toHaveLength(0);
      t.browser.navigate('https://chatgpt.com/');
      await t.say();
      expect(t.calls()).toHaveLength(1);
      expect(t.calls()[0]?.[0]).toBe(CHAT_WORLD_ID);
      expect(t.calls()[0]?.[1][0]?.code).toContain('"origin":"https://chatgpt.com"');
    });

    it.each(['render-process-gone', 'did-navigate'])(
      'drops waiting text on website %s',
      async (name) => {
        const t = pasting();
        t.browser.setPrefs(on);
        t.browser.open();
        t.browser.navigate('https://chatgpt.com/');
        t.setPasting.mock.calls.at(-1)?.[0]?.onLine(line); // still waiting
        if (name === 'did-navigate') t.browser.navigate('https://example.com/');
        else t.view().webContents.emit(name, {}, { reason: 'crashed' });
        t.browser.navigate('https://chatgpt.com/');
        await vi.advanceTimersByTimeAsync(MAX_WAIT_MS);
        expect(t.calls()).toHaveLength(0);
      },
    );

    it.each([
      ['another conversation', '/c/one', '/c/two', 0],
      ['a new chat', '/c/one', '/', 0],
      ['an older conversation from a new chat', '/', '/c/one', 0],
    ])('moving to %s: waiting text', async (_name, from, to, sent) => {
      const t = pasting();
      t.browser.setPrefs(on);
      t.browser.open();
      t.browser.navigate(`https://chatgpt.com${from}`);
      t.setPasting.mock.calls.at(-1)?.[0]?.onLine(line);
      t.view().webContents.emit('did-navigate-in-page', {}, `https://chatgpt.com${to}`, true);
      await vi.advanceTimersByTimeAsync(MAX_WAIT_MS);
      expect(t.calls()).toHaveLength(sent);
    });

    it('keeps waiting text when the new chat gets its name from what was sent', async () => {
      const t = pasting();
      t.browser.setPrefs(on);
      t.browser.open();
      t.browser.navigate('https://chatgpt.com/');
      await t.say();
      expect(t.calls()).toHaveLength(1);
      t.setPasting.mock.calls.at(-1)?.[0]?.onLine(line);
      t.view().webContents.emit('did-navigate-in-page', {}, 'https://chatgpt.com/c/new', true);
      await vi.advanceTimersByTimeAsync(MAX_WAIT_MS);
      expect(t.calls()).toHaveLength(2);
    });
  });

  it('logs no addresses or titles', () => {
    const { browser, view, deps } = setup();
    browser.open();
    browser.navigate('secret.example.com');
    view().webContents.emit('did-fail-load', {}, -105, 'secret', 'https://secret', true);
    browser.close();
    expect(JSON.stringify(deps.log.mock.calls)).not.toContain('secret');
  });
});

const BOX = { x: 0, y: 50, width: 800, height: 550 };
const stateOf = (sent: [string, unknown][]) => sent.at(-1)?.[1] as BrowserState;

describe('home page', () => {
  it('starts at home without a website view, until an address is opened', () => {
    const t = setup(false, null);
    expect(t.browser.open()).toMatchObject({ home: true, url: '', title: '', canGoBack: false });
    t.browser.setBounds(BOX);
    t.browser.command('back');
    t.browser.command('reload');
    expect(t.views).toHaveLength(0);
    expect(t.browser.isViewVisible()).toBe(false);
    expect(t.browser.navigate('example.com')).toBe(true);
    expect(t.view().webContents.loadURL).toHaveBeenCalledWith('https://example.com');
    expect(t.view().setVisible).toHaveBeenLastCalledWith(true);
    expect(t.browser.getState()).toMatchObject({ home: false, url: 'https://example.com' });
  });

  it('keeps the old website hidden and muted until the chosen page is there', () => {
    const t = setup(false, null);
    t.browser.open();
    t.browser.setBounds(BOX);
    t.browser.navigate('old.example');
    const { webContents, setVisible } = t.view();
    t.browser.command('home');
    webContents.loadURL.mockImplementationOnce(() => Promise.resolve()); // a slow network
    expect(t.browser.navigate('new.example')).toBe(true);
    expect(t.browser.getState()).toMatchObject({ home: true, loading: true, site: '' });
    expect(setVisible).toHaveBeenLastCalledWith(false);
    expect(webContents.setAudioMuted).toHaveBeenLastCalledWith(true);
    webContents.emit('did-navigate', {}, 'https://new.example/');
    expect(t.browser.getState()).toMatchObject({ home: false });
    expect(setVisible).toHaveBeenLastCalledWith(true);
    expect(webContents.setAudioMuted).toHaveBeenLastCalledWith(false);
    // Home again: an address that fails shows the error, not the home page for ever.
    t.browser.command('home');
    webContents.loadURL.mockImplementationOnce(() => Promise.resolve());
    t.browser.navigate('gone.example');
    webContents.emit('did-fail-load', {}, -105, 'x', 'https://gone.example/', true);
    expect(t.browser.getState()).toMatchObject({ home: false, error: 'load' });
  });

  it('forgets the mouse on the website as soon as it is on the app page', () => {
    const t = setup(true, null);
    t.browser.open();
    t.browser.setBounds(BOX);
    t.browser.navigate('example.com');
    const move = (target: { emit(name: string, ...a: unknown[]): void }) =>
      target.emit('before-mouse-event', {}, { type: 'mouseMove', x: 5, y: 200 });
    move(t.view().webContents);
    expect(t.browser.getState().pointer).toBe('inside');
    t.sent.length = 0;
    move(t.page);
    move(t.page);
    expect(t.sent).toHaveLength(1); // at once, and only on a change
    expect(t.sent[0]?.[1]).toMatchObject({ pointer: null });
    move(t.view().webContents);
    expect(t.browser.getState().pointer).toBe('inside');
  });

  it('says where the website really is, not what the page calls itself', () => {
    const t = setup(false, null);
    expect(t.browser.open().site).toBe('');
    t.browser.navigate('https://accounts.google.com.evil.example/login');
    expect(t.browser.getState().site).toBe('accounts.google.com.evil.example');
    t.browser.navigate('http://plain.example/');
    expect(t.browser.getState().site).toBe('Not secure - plain.example');
  });

  it('goes home over a loaded website and back to it', () => {
    const t = setup(false, null);
    t.browser.open();
    t.browser.setBounds(BOX);
    t.browser.navigate('example.com');
    const { webContents, setVisible } = t.view();
    t.browser.command('home');
    expect(setVisible).toHaveBeenLastCalledWith(false);
    expect(webContents.setAudioMuted).toHaveBeenLastCalledWith(true);
    expect(webContents.close).not.toHaveBeenCalled();
    expect(t.deps.closePopups).toHaveBeenCalled();
    expect(t.page.focus).toHaveBeenCalled();
    expect(t.browser.getState()).toMatchObject({
      home: true,
      url: '',
      canGoBack: true,
      canGoForward: false,
    });
    expect(t.browser.isViewVisible()).toBe(false);
    expect(t.browser.permissionFacts(webContents).visible).toBe(false);
    t.browser.command('back');
    expect(setVisible).toHaveBeenLastCalledWith(true);
    expect(webContents.setAudioMuted).toHaveBeenLastCalledWith(false);
    expect(webContents.loadURL).toHaveBeenCalledTimes(1);
  });

  it('goes home from a website with no history to go back to', () => {
    const t = setup(false, null);
    t.browser.open();
    t.browser.navigate('example.com');
    const { navigationHistory } = t.view().webContents;
    navigationHistory.canGoBack.mockReturnValue(false);
    expect(t.browser.getState().canGoBack).toBe(true);
    t.browser.command('back');
    expect(navigationHistory.goBack).not.toHaveBeenCalled();
    expect(t.browser.getState().home).toBe(true);
  });

  it('goes on where it was after reopening, and is home after clearing data', async () => {
    const t = setup(false, null);
    t.browser.open();
    t.browser.navigate('example.com');
    t.browser.command('home');
    t.browser.close();
    expect(t.browser.open()).toMatchObject({ home: true, canGoBack: true });
    expect(t.views).toHaveLength(1);
    t.browser.command('back');
    expect(t.browser.getState().url).toBe('https://example.com');
    t.browser.close();
    expect(t.browser.open()).toMatchObject({ home: false, url: 'https://example.com' });
    await t.browser.clearData();
    expect(t.browser.getState()).toMatchObject({ home: true, canGoBack: false });
    expect(t.views).toHaveLength(3);
  });

  it('sends nothing to ChatGPT while at home', async () => {
    const t = setup(false, null);
    let sink: Parameters<PastingPort['setPasting']>[0] = null;
    t.browser.connectPasting({ setPasting: (next) => void (sink = next) });
    t.browser.setPrefs({ pasteNoticeAccepted: true, pasteMode: 'send' });
    t.browser.open();
    t.browser.navigate('https://chatgpt.com/');
    const say = () =>
      (sink as { onLine(l: object): void } | null)?.onLine({
        sourceId: 'share:a',
        text: 'x',
      });
    say(); // waiting when home is pressed: dropped
    t.browser.command('home');
    expect(t.browser.getState().pasteStatus).toBe('elsewhere');
    say();
    t.browser.command('back');
    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS);
    expect(t.view().webContents.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
  });
});

describe('pointer', () => {
  it('pushes the zone only when it changes, and forgets it at home', () => {
    const t = setup(false, null);
    t.browser.open();
    t.browser.setBounds(BOX);
    t.browser.navigate('example.com');
    const move = (y: number) => {
      t.view().webContents.emit('before-mouse-event', {}, { type: 'mouseMove', x: 5, y });
      vi.advanceTimersByTime(STATE_PUSH_MS);
    };
    vi.advanceTimersByTime(STATE_PUSH_MS);
    t.sent.length = 0;
    for (const y of [100, 101, 200]) move(y);
    expect(t.sent).toHaveLength(1);
    expect(stateOf(t.sent).pointer).toBe('inside');
    move(4);
    move(0);
    expect(t.sent).toHaveLength(2);
    expect(stateOf(t.sent).pointer).toBe('top');
    move(5);
    expect(stateOf(t.sent).pointer).toBe('inside');
    move(BOX.height - 2);
    expect(stateOf(t.sent).pointer).toBe('bottom');
    t.browser.command('home');
    expect(t.browser.getState().pointer).toBeNull();
    t.browser.command('back');
    expect(t.browser.getState().pointer).toBeNull();
  });

  it('tells the page the mouse came in even when the website moves at that moment', () => {
    const t = setup(false, null);
    t.browser.open();
    t.browser.setBounds(BOX);
    t.browser.navigate('example.com');
    vi.advanceTimersByTime(STATE_PUSH_MS);
    t.sent.length = 0;
    t.view().webContents.emit('before-mouse-event', {}, { type: 'mouseMove', x: 5, y: 100 });
    t.browser.setBounds({ ...BOX, y: BOX.y + 30, height: BOX.height - 30 });
    vi.advanceTimersByTime(STATE_PUSH_MS);
    const zones = t.sent.map(([, state]) => (state as { pointer: unknown }).pointer);
    expect(zones).toEqual(['inside', null]);
  });
});

describe('Escape', () => {
  it('goes to the app only while nothing but the website is on screen', () => {
    const t = setup(false, null);
    const toPage = vi.fn();
    Object.assign(t.win.webContents, { focus: vi.fn(), sendInputEvent: toPage });
    t.browser.open();
    t.browser.setBounds(BOX);
    t.browser.navigate('example.com');
    const press = () => {
      const preventDefault = vi.fn();
      t.view().webContents.emit(
        'before-input-event',
        { preventDefault },
        { type: 'keyDown', key: 'Escape', isAutoRepeat: false },
      );
      return preventDefault;
    };
    expect(press()).not.toHaveBeenCalled(); // the website's own Escape
    expect(toPage).not.toHaveBeenCalled();
    t.browser.setBounds({ ...BOX, bare: true });
    expect(press()).toHaveBeenCalled();
    expect(toPage).toHaveBeenCalledWith({ type: 'keyDown', keyCode: 'Escape' });
  });
});

describe('website full screen', () => {
  function fullScreen(maximized = false) {
    const t = setup(true, null);
    t.full.maximized = maximized;
    t.browser.open();
    t.browser.setBounds(BOX);
    t.browser.navigate('example.com');
    const { webContents } = t.view();
    webContents.emit('before-mouse-event', {}, { type: 'mouseDown', x: 1, y: 50 });
    t.full.screen = true; // Electron switches the window itself
    t.full.maximized = false;
    webContents.emit('enter-html-full-screen');
    expect(t.browser.getState().fullScreen).toBe(true);
    return { ...t, webContents };
  }
  const exitScripts = (t: ReturnType<typeof fullScreen>) =>
    t.webContents.executeJavaScriptInIsolatedWorld.mock.calls.filter((c) => c[0] === EXIT_WORLD_ID);

  it.each(['close', 'home', 'navigation', 'crash', 'command', 'clear'] as const)(
    'leaves full screen on %s, a maximized window stays maximized',
    async (how) => {
      const t = fullScreen(true);
      if (how === 'close') t.browser.close();
      else if (how === 'home') t.browser.command('home');
      else if (how === 'command') t.browser.command('exitFullScreen');
      else if (how === 'clear') await t.browser.clearData();
      else if (how === 'crash') t.webContents.emit('render-process-gone', {}, { reason: 'oom' });
      else {
        const details = { isMainFrame: true, isSameDocument: false };
        t.webContents.emit('did-start-navigation', details);
      }
      expect(t.full).toEqual({ screen: false, maximized: true });
      expect(t.browser.getState().fullScreen).toBe(false);
      expect(exitScripts(t)).toHaveLength(how === 'crash' ? 0 : 1);
    },
  );

  it('Esc always leaves, the page never sees it, and coming back needs a new click', () => {
    const t = fullScreen();
    const facts = () => t.browser.permissionFacts(t.webContents as never).inputAt;
    expect(facts()).not.toBeNull();
    const preventDefault = vi.fn();
    t.webContents.emit(
      'before-input-event',
      { preventDefault },
      { type: 'keyDown', key: 'Escape' },
    );
    expect(preventDefault).toHaveBeenCalled();
    expect(t.browser.getState().fullScreen).toBe(false);
    expect(facts()).toBeNull();
    // The script that leaves must not count as a click for the website.
    expect(exitScripts(t)[0]).toHaveLength(2);
  });

  it('follows the website leaving, without maximizing a normal window', () => {
    const t = fullScreen();
    t.webContents.emit('leave-html-full-screen');
    expect(t.full).toEqual({ screen: false, maximized: false });
    expect(t.browser.getState().fullScreen).toBe(false);
    expect(t.win.maximize).not.toHaveBeenCalled();
  });

  it('the command leaves the window out of full screen even without a website', () => {
    const t = setup(false, null);
    t.browser.open();
    t.full.screen = true;
    t.browser.command('exitFullScreen');
    expect(t.full.screen).toBe(false);
  });
});

describe('captions', () => {
  const captions = {
    rect: { x: 0, y: 500, width: 800, height: 60 },
    compact: false,
    rows: [{ name: 'A', tone: 1, text: 'hi' }],
  };

  it('are made only when needed, above the website, and follow its visibility', async () => {
    const t = setup(true, null);
    t.browser.setCaptions(captions); // closed: ignored
    t.browser.open();
    t.browser.setCaptions(null);
    expect(t.captionViews).toHaveLength(0);
    t.browser.navigate('example.com');
    t.browser.setBounds(BOX);
    t.browser.setCaptions(captions);
    const [layer] = t.captionViews;
    layer?.webContents.emit('did-finish-load');
    await vi.advanceTimersByTimeAsync(0);
    expect(layer?.setVisible).toHaveBeenLastCalledWith(true);
    for (const hide of [() => t.browser.setBounds(null), () => t.browser.command('home')]) {
      hide();
      expect(layer?.setVisible).toHaveBeenLastCalledWith(false);
      t.browser.command('back');
      t.browser.setBounds(BOX);
      expect(layer?.setVisible).toHaveBeenLastCalledWith(true);
    }
    t.win.contentView.addChildView.mockClear();
    t.view().webContents.close.mockClear();
    void t.browser.clearData(); // the website view is made again, the captions stay on top
    return vi.runAllTimersAsync().then(() => {
      t.browser.navigate('example.com');
      expect(t.win.contentView.addChildView.mock.calls.at(-1)?.[0]).toBe(layer);
      t.browser.close();
      expect(layer?.webContents.close).toHaveBeenCalled();
      expect(t.win.contentView.removeChildView).toHaveBeenCalledWith(layer);
    });
  });
});
