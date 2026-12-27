import type { BrowserWindow, WebContents, WebContentsView } from 'electron';
import {
  BROWSER_IPC,
  CLOSED_BROWSER_STATE,
  FLOAT_BROWSER_IPC,
  type BrowserBounds,
  type BrowserCommand,
  type BrowserPrefs,
  type BrowserPrefsUpdate,
  type BrowserState,
  type CaptionView,
  type KeyEnabled,
  type Keymap,
} from '@hostbridge/shared';
import { isWebUrl, parseAddress } from './address';
import { createCaptions } from './captions';
import {
  buildCancelScript,
  buildChatScript,
  buildPictureScript,
  CHAT_WORLD_ID,
  FOLLOW_RESULT_SCRIPT,
  isFollowResult,
  PICTURE_TIMEOUT_MS,
} from './chat-adapter';
import { clampToContent } from './clamp';
import { createFullScreen } from './full-screen';
import { popupTitle } from './popups';
import { matchInAppKey } from './keys';
import { CALL_TIMEOUT_MS, chatOriginOf, conversationOf, createPaster } from './paste';

/** A page load fires many events in a row; the app page gets one state for each burst (ms). */
export const STATE_PUSH_MS = 50;
const CORNER_RADIUS = 8;
/** The mouse this near the website's top edge may bring the hidden address bar back (pixels). */
export const TOP_ZONE = 4;
/** Chromium's "load was aborted" code: a new navigation or Stop, not a failure. */
const ERR_ABORTED = -3;

export interface BrowserControllerDeps {
  win: BrowserWindow;
  /** A new website view in the browser session. */
  createView(): WebContentsView;
  clearSessionData(): Promise<void>;
  /** The test page that stands in for the home page; null: the app page draws the home page. */
  homeUrl: string | null;
  /** The view that draws captions above the website, and the app page it loads. */
  createCaptionsView(): WebContentsView;
  captionsUrl: string;
  /** The button on the captions: they move to a window of their own. */
  detachCaptions(): void;
  /** The local test page lines may also be pasted into; null in the shipped app. */
  testChatOrigin: string | null;
  getKeymap(): Keymap;
  getKeyEnabled(): KeyEnabled;
  closePopups(): void;
  /** A picture of the screen (JPEG, base64), or null when it could not be taken. */
  takePicture(): Promise<string | null>;
  /** The browser's own window (ADR-0039). It loads its page after `openFloat` returned. */
  openFloat(onClose: () => void): BrowserWindow;
  loadFloat(float: BrowserWindow): void;
  closeFloat(): void;
  detached: boolean;
  prefs: BrowserPrefs;
  savePrefs(prefs: BrowserPrefs): void;
  /** Event names, codes and counts only: never addresses, titles or typed text. */
  log(event: string, data?: Record<string, string | number>): void;
  /** A new opening: events already logged may be logged again. */
  resetLog(): void;
}

/** How long the outcome of a screenshot stays on screen. */
const SCREENSHOT_NOTE_MS = 5000;
/** All that is taken from the page's answer; anything else counts as a failure. */
const SCREENSHOT_RESULTS = ['ok', 'added', 'not-attached', 'no-composer', 'wrong-page'] as const;

/** Part of the website's height that one press of a scroll key moves. */
const SCROLL_STEP = 0.4;

/** The part of the subtitle service that copies final lines to main. */
export interface PastingPort {
  setPasting(
    sink: {
      onLine(line: { sourceId: string; text: string }): void;
      onSpeaking(sourceId: string, speaking: boolean): void;
      onStop(): void;
    } | null,
  ): void;
}

export interface BrowserController {
  isOpen(): boolean;
  /** Open, and the website is on screen right now. */
  isViewVisible(): boolean;
  /** What the clipboard rule needs to know about a request from these contents. */
  permissionFacts(contents: unknown): {
    visible: boolean;
    ownContents: boolean;
    focused: boolean;
    inputAt: number | null;
  };
  open(): BrowserState;
  close(): void;
  /** `from`: the window whose page reports; only the one the website is in counts. */
  setBounds(bounds: BrowserBounds, from?: BrowserWindow): void;
  /** Into its own window, or back. Kept for the next opening. */
  setDetached(on: boolean): void;
  navigate(address: string): boolean;
  command(command: BrowserCommand): void;
  /** One step, as a turn of the mouse wheel over the middle of the website. */
  scroll(direction: 'up' | 'down'): void;
  /** Takes a picture of the screen and sends it to ChatGPT, if that is on screen. */
  sendScreen(): Promise<void>;
  getState(): BrowserState;
  getPrefs(): BrowserPrefs;
  setPrefs(prefs: BrowserPrefsUpdate): BrowserPrefs;
  clearData(): Promise<void>;
  /** Captions over the website, or null. Ignored while browser mode is closed. */
  setCaptions(captions: CaptionView): void;
  /** Subtitles start after the browser, so they are connected later. */
  connectPasting(port: PastingPort): void;
}

/** The one website view inside the main window (ADR-0033). */
export function createBrowserController(deps: BrowserControllerDeps): BrowserController {
  const { win } = deps;
  let view: WebContentsView | null = null;
  let open = false;
  let detached = deps.detached;
  /** The window the website is in: the main window, or its own. */
  let host = win;
  /** The app's own home page is showing; the website, if any, waits hidden behind it. */
  let home = deps.homeUrl === null;
  let pointer: BrowserState['pointer'] = null;
  /** Where the website was last placed, to notice a move. */
  let placedAt = '';
  let bounds: BrowserBounds = null;
  let error: BrowserState['error'] = null;
  /** The last http(s) address, in memory only. */
  let lastUrl: string | null = null;
  /** The view is placed and shown (not hidden for a dialog). */
  let shown = false;
  /** On the home page, waiting for a chosen address: the page behind must not show meanwhile. */
  let leaving = false;
  /** When a real click or key press last reached the view. Only the time is kept. */
  let inputAt: number | null = null;
  let prefs = { ...deps.prefs };
  let pushTimer: ReturnType<typeof setTimeout> | null = null;
  let pastingPort: PastingPort | null = null;
  /** Subtitle lines are being copied to the paster. */
  let tapped = false;
  /** Numbers the page calls, so one can be cancelled. */
  let callId = 0;
  let screenshot: BrowserState['screenshot'] = null;
  let screenshotTimer: ReturnType<typeof setTimeout> | null = null;
  /** The subtitle call that is in the page now; a picture waits for it. */
  let textCall: Promise<unknown> = Promise.resolve();

  const chatOrigin = (): string | null =>
    view && !home ? chatOriginOf(view.webContents.getURL(), deps.testChatOrigin) : null;
  /** How keeping the question in sight ended, for the log only. */
  const logFollow = (contents: WebContents): void => {
    if (contents.isDestroyed()) return;
    void contents
      .executeJavaScriptInIsolatedWorld(CHAT_WORLD_ID, [{ code: FOLLOW_RESULT_SCRIPT }])
      .then((kind: unknown) => {
        if (isFollowResult(kind)) deps.log('follow', { kind });
      })
      .catch(() => undefined);
  };
  const paster = createPaster({
    pageAllowed: () => chatOrigin() !== null,
    async runInPage(text) {
      // Read again right before the call: the page may have moved since the line arrived.
      const origin = chatOrigin();
      if (!view || origin === null) return 'wrong-page';
      if (screenshot === 'sending') return 'busy'; // one at a time in the message box
      // Electron holds scripts until a loading page is done, which may be too late or elsewhere.
      if (view.webContents.isLoadingMainFrame()) return 'no-composer';
      callId += 1;
      const code = buildChatScript({
        text,
        origin,
        deadline: Date.now() + CALL_TIMEOUT_MS,
        id: callId,
      });
      const { webContents } = view;
      const call = webContents.executeJavaScriptInIsolatedWorld(CHAT_WORLD_ID, [{ code }]);
      textCall = call.catch(() => undefined);
      const result: unknown = await call;
      if (result === 'ok') logFollow(webContents);
      return result;
    },
    cancelInPage() {
      if (!view || view.webContents.isDestroyed()) return;
      const code = buildCancelScript(callId);
      void view.webContents
        .executeJavaScriptInIsolatedWorld(CHAT_WORLD_ID, [{ code }])
        .catch(() => undefined);
    },
    now: () => Date.now(),
    schedule(run, ms) {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    onStatus: () => pushSoon(),
    log: deps.log,
  });
  const sink = { onLine: paster.addLine, onSpeaking: paster.setSpeaking, onStop: paster.drop };
  /** Lines are copied only while browser mode is open and a paste mode is on. */
  const syncPasting = (): void => {
    const mode = open ? prefs.pasteMode : 'off';
    paster.setMode(mode);
    const wanted = mode !== 'off' && pastingPort !== null;
    if (wanted === tapped) return;
    tapped = wanted;
    pastingPort?.setPasting(wanted ? sink : null);
  };

  const isViewVisible = (): boolean =>
    open && !home && shown && view !== null && host.isVisible() && !host.isMinimized();

  const getState = (): BrowserState => {
    if (open && home) {
      return {
        ...CLOSED_BROWSER_STATE,
        open,
        detached: host !== win,
        home,
        loading: leaving,
        canGoBack: view !== null || lastUrl !== null,
        pasteMode: prefs.pasteMode,
        pasteStatus: paster.status(),
        screenshot,
      };
    }
    if (!open || !view)
      return { ...CLOSED_BROWSER_STATE, open, detached: host !== win, screenshot };
    const contents = view.webContents;
    return {
      open: true,
      detached: host !== win,
      url: contents.getURL().slice(0, 2048),
      title: contents.getTitle().slice(0, 300),
      site: popupTitle(contents.getURL()),
      loading: error !== 'crashed' && contents.isLoading(),
      // With nothing left to go back to, Back returns to the home page.
      canGoBack: contents.navigationHistory.canGoBack() || deps.homeUrl === null,
      canGoForward: contents.navigationHistory.canGoForward(),
      error,
      home,
      fullScreen: fullScreen.isOn(),
      pointer,
      pasteMode: prefs.pasteMode,
      pasteStatus: paster.status(),
      screenshot,
    };
  };

  const push = (): void => {
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = null;
    const state = getState();
    if (!win.isDestroyed()) win.webContents.send(BROWSER_IPC.state, state);
    if (host !== win && !host.isDestroyed()) host.webContents.send(BROWSER_IPC.state, state);
  };
  const pushSoon = (): void => {
    if (open) pushTimer ??= setTimeout(push, STATE_PUSH_MS);
  };

  const reportScreenshot = (next: NonNullable<BrowserState['screenshot']>): void => {
    if (screenshotTimer) clearTimeout(screenshotTimer);
    screenshotTimer = null;
    screenshot = next;
    push();
    if (next === 'sending') return;
    screenshotTimer = setTimeout(() => {
      screenshotTimer = null;
      screenshot = null;
      push();
    }, SCREENSHOT_NOTE_MS);
  };
  /** The picture only goes to the page that was on screen when the key was pressed. */
  const sendPicture = async (contents: WebContents, origin: string): Promise<unknown> => {
    const picture = await deps.takePicture();
    if (picture === null) return 'no-picture';
    await textCall;
    if (view?.webContents !== contents || chatOrigin() !== origin) return 'wrong-page';
    if (contents.isLoadingMainFrame()) return 'no-composer';
    callId += 1;
    const code = buildPictureScript({
      picture,
      origin,
      deadline: Date.now() + CALL_TIMEOUT_MS,
      id: callId,
    });
    // A page that goes away never answers.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve('no-answer'), PICTURE_TIMEOUT_MS);
    });
    const call = contents.executeJavaScriptInIsolatedWorld(CHAT_WORLD_ID, [{ code }]);
    return Promise.race([call, timeout]).finally(() => clearTimeout(timer));
  };

  const fullScreen = createFullScreen(
    () => host,
    () => {
      // Going back into full screen needs a new click.
      if (!fullScreen.isOn()) inputAt = null;
      pushSoon();
    },
  );
  const captions = createCaptions({
    win,
    createView: deps.createCaptionsView,
    url: deps.captionsUrl,
    detach: deps.detachCaptions,
    focusSite() {
      if (isViewVisible() && win.isFocused()) view?.webContents.focus();
    },
    sendDrag(drag) {
      if (!win.isDestroyed()) win.webContents.send(BROWSER_IPC.captionDrag, drag);
    },
    log: deps.log,
  });

  const load = (url: string): void => {
    // A failed load is reported by did-fail-load; the rejected promise adds nothing.
    void view?.webContents.loadURL(url).catch(() => undefined);
  };

  const focusAppPage = (): void => {
    if (!host.isDestroyed() && host.isFocused()) host.webContents.focus();
  };

  const applyBounds = (): void => {
    const rect = bounds && !home ? clampToContent(host, bounds) : null;
    shown = view !== null && rect !== null && rect.width > 0 && rect.height > 0;
    // After a move the mouse is somewhere else on the website: report its zone again.
    const next = JSON.stringify(shown ? rect : null);
    if (next !== placedAt && pointer !== null) {
      // The page may not have heard yet that the mouse came in; without that its bar stays open.
      if (pushTimer) push();
      pointer = null;
      pushSoon();
    }
    placedAt = next;
    captions.show(open && shown && host === win);
    if (!view) return;
    if (rect && shown) {
      view.setBounds(rect);
      view.setVisible(true);
    } else {
      view.setVisible(false);
      focusAppPage(); // a dialog opened on the app page gets the keyboard
    }
  };

  const watch = (created: WebContentsView): void => {
    const contents = created.webContents;
    const current = (): boolean => view === created;
    const onChange = (): void => {
      if (current()) pushSoon();
    };
    let conversation: string | null = null;
    const remember = (url: string): void => {
      // Words meant for one conversation never land in another. A new chat gets its name late.
      const next = conversationOf(url);
      const named = conversation === null && paster.asked();
      if (current() && next !== conversation && !named) paster.drop();
      conversation = next;
      if (current() && isWebUrl(url)) lastUrl = url;
      onChange();
    };
    contents.on('did-start-loading', onChange);
    contents.on('did-stop-loading', () => {
      if (current()) leaving = false; // the address led to no page
      onChange();
    });
    contents.on('page-title-updated', onChange);
    contents.on('did-navigate', (_event, url) => {
      // Lines collected for ChatGPT are never kept for later, on another page or back on it.
      if (current() && chatOrigin() === null) paster.drop();
      if (current() && leaving) leaveHome(null);
      remember(url);
    });
    contents.on('did-finish-load', () => {
      if (current()) paster.pageLoaded();
    });
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) remember(url);
    });
    contents.on('enter-html-full-screen', () => {
      if (current() && open && !home) fullScreen.entered();
      else fullScreen.exit(contents);
    });
    contents.on('leave-html-full-screen', () => {
      if (current()) fullScreen.left();
    });
    contents.on('did-start-navigation', (details) => {
      if (!current() || !details.isMainFrame || details.isSameDocument) return;
      fullScreen.leave(contents);
      error = null;
      onChange();
    });
    contents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
      if (!current() || !isMainFrame || code === ERR_ABORTED) return;
      error = 'load';
      deps.log('load-failed', { code });
      if (leaving) leaveHome(null);
      onChange();
    });
    contents.on('render-process-gone', (_event, details) => {
      if (!current()) return;
      error = 'crashed';
      fullScreen.leave(null);
      paster.drop();
      deps.log('page-gone', { reason: details.reason });
      onChange();
    });
    // The website has the keyboard here. Only the NAME of a mapped in-app action leaves this
    // handler; no other key is read, kept, logged or sent.
    contents.on('before-input-event', (event, input) => {
      if (!current() || !open || home || input.type !== 'keyDown') return;
      // The page never gets to block the way out.
      if (input.key === 'Escape' && fullScreen.isOn()) {
        event.preventDefault();
        fullScreen.exit(contents);
        return;
      }
      // Only the website is on screen: Escape is the way out, so the app page gets it (and the
      // keyboard). At any other time the website keeps its Escape.
      if (input.key === 'Escape' && host === win && bounds?.bare) {
        event.preventDefault();
        if (input.isAutoRepeat || win.isDestroyed()) return;
        win.webContents.focus();
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
        return;
      }
      const action = matchInAppKey(input, deps.getKeymap(), deps.getKeyEnabled());
      if (!action) {
        inputAt = Date.now();
        fullScreen.beforeInput();
        return;
      }
      event.preventDefault();
      if (input.isAutoRepeat || win.isDestroyed()) return;
      // Its own window has its own lock; the other keys belong to the call.
      if (action === 'toggleLock' && host !== win)
        host.webContents.send(FLOAT_BROWSER_IPC.toggleLock);
      else win.webContents.send(BROWSER_IPC.shortcut, action);
    });
    // Real mouse input only reaches main here; events made by the page's scripts do not.
    contents.on('before-mouse-event', (_event, mouse) => {
      if (!current() || !open || home) return;
      if (mouse.type === 'mouseDown') {
        inputAt = Date.now();
        fullScreen.beforeInput();
      } else if (mouse.type === 'mouseMove') {
        const height = view?.getBounds().height ?? 0;
        const zone =
          mouse.y <= TOP_ZONE ? 'top' : mouse.y >= height - 1 - TOP_ZONE ? 'bottom' : 'inside';
        if (zone === pointer) return;
        pointer = zone;
        pushSoon();
      }
    });
  };

  const createView = (url: string): void => {
    const created = deps.createView();
    view = created;
    error = null;
    watch(created);
    created.setVisible(false); // until the page says where
    created.setBorderRadius(CORNER_RADIUS);
    host.contentView.addChildView(created);
    captions.raise();
    load(url);
  };

  const destroyView = (): void => {
    const old = view;
    if (!old) return;
    fullScreen.leave(old.webContents);
    view = null;
    leaving = false;
    error = null;
    paster.drop();
    shown = false;
    inputAt = null;
    pointer = null;
    captions.show(false);
    if (!host.isDestroyed()) host.contentView.removeChildView(old);
    // Electron does not close a view's contents itself, not even when the window closes.
    const contents = old.webContents as WebContentsView['webContents'] | undefined;
    if (contents && !contents.isDestroyed()) contents.close();
  };

  const goHome = (): void => {
    if (home) return;
    leaving = false;
    fullScreen.leave(view?.webContents ?? null);
    home = true;
    pointer = null;
    inputAt = null;
    paster.drop();
    deps.closePopups();
    view?.webContents.setAudioMuted(true); // nothing plays with no website on screen
    applyBounds();
    push();
  };

  /** Shows the website again: the one waiting, or `url`. */
  const leaveHome = (url: string | null): void => {
    const first = url ?? lastUrl;
    if (!view && first === null) return;
    if (view && url !== null) {
      // The home page stays until the new page is there, never the old one in between.
      leaving = true;
      load(url);
      pushSoon();
      return;
    }
    home = false;
    leaving = false;
    if (view) view.webContents.setAudioMuted(false);
    else createView(first as string);
    applyBounds();
    push();
  };

  /** Moves the website, as it is, to the window it belongs in now. The page there places it. */
  const syncHost = (): void => {
    const wanted = open && detached;
    if (wanted === (host !== win)) return;
    fullScreen.leave(view?.webContents ?? null);
    const from = host;
    const float = wanted ? deps.openFloat(() => close()) : null;
    const next = float ?? win;
    view?.setVisible(false);
    if (view) {
      if (!from.isDestroyed()) from.contentView.removeChildView(view);
      if (!next.isDestroyed()) next.contentView.addChildView(view);
    }
    host = next;
    bounds = null;
    pointer = null;
    applyBounds();
    if (float) {
      watchMouse(float.webContents);
      float.webContents.on('render-process-gone', () => {
        if (host === float) close();
      });
      deps.loadFloat(float);
    } else {
      captions.raise();
      deps.closeFloat();
    }
    deps.log(float ? 'detached' : 'attached');
  };

  const close = (): void => {
    if (!open) return;
    fullScreen.leave(view?.webContents ?? null);
    open = false;
    syncHost(); // a kept website waits in the main window
    captions.destroy();
    pointer = null;
    placedAt = '';
    bounds = null;
    shown = false;
    inputAt = null;
    syncPasting();
    deps.closePopups();
    if (prefs.keepLoaded) {
      view?.setVisible(false);
      view?.webContents.setAudioMuted(true); // nothing plays with no website on screen
    } else destroyView();
    focusAppPage();
    push();
    deps.log('closed');
  };

  // The website must never stay on top of the home screen: a reload or crash of the app page
  // leaves browser mode. (Before the first open these do nothing.)
  const pageGone = (): void => close();
  win.webContents.on('did-start-loading', pageGone);
  win.webContents.on('render-process-gone', pageGone);
  // The mouse is on the app's own page (the address bar): the website's last report is over. Sent
  // at once, so that coming back to the website is always a change the page sees.
  function watchMouse(page: WebContents): void {
    page.on('before-mouse-event', (_event, mouse) => {
      if (pointer === null || mouse.type !== 'mouseMove') return;
      pointer = null;
      push();
    });
  }
  watchMouse(win.webContents);
  win.on('closed', () => {
    open = false;
    syncPasting();
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = null;
    captions.destroy();
    destroyView();
  });

  return {
    isOpen: () => open,
    isViewVisible,
    permissionFacts(contents) {
      const own = view !== null && contents === view.webContents;
      return {
        visible: isViewVisible(),
        ownContents: own,
        focused: own && view !== null && view.webContents.isFocused(),
        inputAt,
      };
    },
    open() {
      if (!open) {
        open = true;
        deps.resetLog();
        syncHost();
        const url = lastUrl ?? deps.homeUrl;
        if (!view && !home) {
          if (url === null) home = true;
          else createView(url);
        } else if (!home) view?.webContents.setAudioMuted(false);
        syncPasting();
        deps.log('opened');
        push();
      }
      return getState();
    },
    close,
    setBounds(next, from = win) {
      if (!open || from !== host) return;
      bounds = next;
      applyBounds();
    },
    setDetached(on) {
      detached = on;
      syncHost();
      push();
    },
    navigate(address) {
      const target = parseAddress(address);
      if (!open || !target) return false;
      if (home || !view) leaveHome(target.url);
      else load(target.url);
      return true;
    },
    command(command) {
      if (!open) return;
      if (command === 'exitFullScreen') return fullScreen.exit(view?.webContents ?? null);
      if (home) {
        if (command === 'back') leaveHome(null);
        return;
      }
      if (!view) return;
      const contents = view.webContents;
      const history = contents.navigationHistory;
      if (command === 'back') {
        if (history.canGoBack()) history.goBack();
        else if (deps.homeUrl === null) goHome();
      } else if (command === 'forward') {
        if (history.canGoForward()) history.goForward();
      } else if (command === 'reload') {
        error = null;
        contents.reload(); // also starts a crashed page again
      } else if (command === 'stop') contents.stop();
      else if (deps.homeUrl === null) goHome();
      else load(deps.homeUrl);
      pushSoon();
    },
    async sendScreen() {
      if (screenshot === 'sending') return;
      const origin = chatOrigin();
      if (!view || !isViewVisible() || origin === null) return reportScreenshot('no-chat');
      const contents = view.webContents;
      const startedAt = Date.now();
      reportScreenshot('sending');
      const result = await sendPicture(contents, origin).catch(() => 'failed');
      const kind = SCREENSHOT_RESULTS.find((name) => name === result) ?? 'failed';
      deps.log('screenshot', { kind, ms: Date.now() - startedAt });
      reportScreenshot(kind === 'ok' ? 'sent' : kind === 'added' ? 'added' : 'failed');
      if (kind === 'ok') logFollow(contents);
    },
    scroll(direction) {
      if (!view || !isViewVisible()) return;
      const { width, height } = view.getBounds();
      // A real wheel event scrolls whatever part of the page is there, also a list inside it.
      view.webContents.sendInputEvent({
        type: 'mouseWheel',
        x: Math.round(width / 2),
        y: Math.round(height / 2),
        deltaX: 0,
        deltaY: Math.round(height * SCROLL_STEP) * (direction === 'up' ? 1 : -1),
        canScroll: true,
      });
    },
    getState,
    getPrefs: () => ({ ...prefs }),
    setPrefs(next) {
      const merged = { ...prefs, ...next };
      if (merged.pasteMode !== 'off' && !merged.pasteNoticeAccepted) {
        throw new Error('Read the notice before turning pasting on');
      }
      const modeChanged = merged.pasteMode !== prefs.pasteMode;
      prefs = merged;
      deps.savePrefs({ ...prefs });
      syncPasting();
      if (modeChanged && open) push();
      if (!prefs.keepLoaded && !open) destroyView();
      return { ...prefs };
    },
    async clearData() {
      // The page is closed first, so it cannot write anything back while its data is deleted.
      deps.closePopups();
      destroyView(); // also drops lines waiting to be pasted
      lastUrl = null;
      home = deps.homeUrl === null;
      try {
        await deps.clearSessionData();
        deps.log('data-cleared');
      } finally {
        if (open && !view) {
          if (!home && deps.homeUrl !== null) createView(deps.homeUrl);
          applyBounds();
          push();
        }
      }
    },
    setCaptions(next) {
      if (open) captions.set(next);
    },
    connectPasting(port) {
      pastingPort = port;
      tapped = false;
      syncPasting();
    },
  };
}
