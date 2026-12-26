import { app, session, WebContentsView, type BrowserWindow, type WebContents } from 'electron';
import {
  APP_HOST,
  APP_SCHEME,
  type BrowserPrefs,
  type KeyEnabled,
  type Keymap,
} from '@hostbridge/shared';
import type { CaptureVisibility } from '../capture-visibility';
import type { Logger } from '../logger';
import { getDevUrl } from '../trust';
import { resolveHomeUrl } from './address';
import { createBrowserController, type BrowserController, type PastingPort } from './controller';
import { browserWebPreferences, guardBrowserContents } from './guards';
import { registerBrowserIpc } from './ipc';
import { createOnceLog } from './log';
import { testChatOrigin } from './paste';
import { allowPermission } from './permissions';
import { createBrowserPopups, MAX_POPUPS, type BrowserPopups } from './popups';
import { takeScreenPicture } from './screen-picture';
import { createBrowserSession } from './session';

export interface BrowserMode {
  /** For `applySecurity`: which contents are websites, and their rules. */
  security: { owns(contents: WebContents): boolean; guard(contents: WebContents): void };
  /** Call once the window exists and before the UI loads. */
  attach(options: {
    win: BrowserWindow;
    captureVisibility: CaptureVisibility;
    prefs: BrowserPrefs;
    savePrefs(prefs: BrowserPrefs): void;
    getKeymap(): Keymap;
    getKeyEnabled(): KeyEnabled;
  }): void;
  /** Call once subtitles exist (after `attach`): their final lines can then be pasted. */
  connect(subtitles: PastingPort): void;
  /** The scroll keys. */
  scroll(direction: 'up' | 'down'): void;
  /** The screenshot key: a picture of the screen goes to ChatGPT. */
  sendScreen(): void;
}

/** The app's captions page, from the dev server or the app's own protocol. */
export function captionsPageUrl(devUrl: string | undefined): string {
  return new URL('captions.html', devUrl ?? `${APP_SCHEME}://${APP_HOST}/`).toString();
}

/** Connects browser mode to Electron. Creating it makes no session, view or window. */
export function createBrowserMode(log: Logger): BrowserMode {
  const once = createOnceLog((name, data) => log.info('browser', name, data));
  const event = once.log;
  let popups: BrowserPopups | null = null;
  let controller: BrowserController | null = null;
  const testHome = process.env['HOSTBRIDGE_BROWSER_HOME'];
  const browserSession = createBrowserSession({
    fromPartition: (partition) => session.fromPartition(partition),
    log: event,
    allows: (contents, permission, isMainFrame, requestingUrl) =>
      controller !== null &&
      allowPermission({
        ...controller.permissionFacts(contents),
        permission,
        isMainFrame,
        requestingUrl,
        allowLocalHttp: !app.isPackaged && Boolean(testHome),
        now: Date.now(),
      }),
  });

  // Never offer a client certificate to a website (Electron would otherwise send the first one).
  app.on('select-client-certificate', (e, contents, _url, _list, callback) => {
    if (!contents || !browserSession.owns(contents)) return;
    e.preventDefault();
    callback();
  });

  return {
    security: {
      owns: (contents) => browserSession.owns(contents),
      guard: (contents) =>
        guardBrowserContents(contents, {
          canOpenPopup: () =>
            controller?.isViewVisible() === true && popups !== null && popups.count() < MAX_POPUPS,
          popupOptions: () => popups?.options() ?? {},
          adoptPopup: (popup, url) => popups?.adopt(popup, url),
          log: event,
        }),
    },
    attach({ win, captureVisibility, prefs, savePrefs, getKeymap, getKeyEnabled }) {
      const created = createBrowserPopups({
        win,
        contentProtected: captureVisibility.get,
        subscribeContentProtection: captureVisibility.subscribe,
        isPackaged: app.isPackaged,
        isBrowserContents: browserSession.owns,
        log: event,
      });
      popups = created;
      const browser = createBrowserController({
        win,
        createView: () =>
          new WebContentsView({
            webPreferences: {
              ...browserWebPreferences(app.isPackaged),
              session: browserSession.get(),
              backgroundThrottling: false,
            },
          }),
        clearSessionData: () => browserSession.get().clearData(),
        homeUrl: resolveHomeUrl(app.isPackaged, testHome),
        // No preload and the app's own session: the app-wide navigation lock covers it.
        createCaptionsView: () =>
          new WebContentsView({ webPreferences: browserWebPreferences(app.isPackaged) }),
        captionsUrl: captionsPageUrl(getDevUrl(app.isPackaged)),
        testChatOrigin: testChatOrigin(app.isPackaged, testHome),
        getKeymap,
        getKeyEnabled,
        closePopups: created.closeAll,
        takePicture: () => takeScreenPicture(win, captureVisibility, created.protect),
        prefs,
        savePrefs,
        log: event,
        resetLog: once.reset,
      });
      controller = browser;
      registerBrowserIpc(win, browser);
    },
    connect: (subtitles) => controller?.connectPasting(subtitles),
    scroll: (direction) => controller?.scroll(direction),
    sendScreen: () => void controller?.sendScreen(),
  };
}
