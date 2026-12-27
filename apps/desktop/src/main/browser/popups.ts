import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron';
import { browserWebPreferences } from './guards';
import { BROWSER_PARTITION } from './session';

export const MAX_POPUPS = 3;
const MAX_TITLE_HOST = 60;

/**
 * The title of a pop-up: where it really is. It has no address bar, and a title chosen by the page
 * could claim to be anyone. The host is in punycode form; a long one keeps its END (the domain).
 */
export function popupTitle(url: string): string {
  try {
    const { protocol, host } = new URL(url);
    const short = host.length > MAX_TITLE_HOST ? `…${host.slice(1 - MAX_TITLE_HOST)}` : host;
    if (protocol === 'https:') return short;
    if (protocol === 'http:') return `Not secure - ${short}`;
  } catch {
    // not an address yet
  }
  return 'Empty page';
}

export interface BrowserPopups {
  count(): number;
  options(): BrowserWindowConstructorOptions;
  adopt(popup: BrowserWindow, url: string): void;
  closeAll(): void;
  /** Hides them from screen capture, or shows them there. */
  protect(hidden: boolean): void;
}

/**
 * The small windows a website opens (sign-in). They are separate windows, so they copy the main
 * window's capture hiding, always-on-top and opacity before they show, and hide and show with it.
 */
export function createBrowserPopups(deps: {
  win: BrowserWindow;
  contentProtected(): boolean;
  subscribeContentProtection(listener: (hidden: boolean) => void): unknown;
  /** The window the website is in (its own, when detached): pop-ups belong to that one. */
  parent?(): BrowserWindow;
  isPackaged: boolean;
  isBrowserContents(contents: BrowserWindow['webContents']): boolean;
  log(event: string): void;
}): BrowserPopups {
  const { win } = deps;
  const open = new Set<BrowserWindow>();
  const each = (run: (popup: BrowserWindow) => void): void => {
    for (const popup of open) if (!popup.isDestroyed()) run(popup);
  };
  const setOnTop = (popup: BrowserWindow, onTop: boolean): void => {
    if (onTop) popup.setAlwaysOnTop(true, 'screen-saver');
    else popup.setAlwaysOnTop(false);
  };
  const applyState = (popup: BrowserWindow): void => {
    popup.setContentProtection(deps.contentProtected());
    setOnTop(popup, win.isAlwaysOnTop());
    popup.setOpacity(win.getOpacity());
  };

  const protect = (hidden: boolean): void => each((popup) => popup.setContentProtection(hidden));
  deps.subscribeContentProtection(() => protect(deps.contentProtected()));
  win.on('hide', () => each((popup) => popup.hide()));
  win.on('show', () =>
    each((popup) => {
      applyState(popup);
      popup.showInactive();
    }),
  );
  win.on('always-on-top-changed', (_event, onTop) => each((popup) => setOnTop(popup, onTop)));

  const closeAll = (): void => {
    each((popup) => popup.destroy());
    open.clear();
  };
  win.on('closed', closeAll);

  return {
    count: () => open.size,
    // These override whatever the website asked for in window.open (size, full screen, frame, ...).
    options: () => ({
      parent: deps.parent?.() ?? win,
      show: false,
      width: 520,
      height: 680,
      x: undefined,
      y: undefined,
      center: true,
      frame: true,
      transparent: false,
      fullscreen: false,
      fullscreenable: false,
      kiosk: false,
      modal: false,
      focusable: true,
      closable: true,
      movable: true,
      resizable: true,
      minimizable: false,
      skipTaskbar: true,
      type: 'toolbar', // not in Alt+Tab, like the main window (D-23)
      autoHideMenuBar: true,
      // Named here: a window opened without an opener (Ctrl-click, noopener) would otherwise
      // be made in the app's own session.
      webPreferences: {
        ...browserWebPreferences(deps.isPackaged),
        partition: BROWSER_PARTITION,
      },
    }),
    adopt(popup, url) {
      // Fail closed: a website never runs outside the browser session.
      if (!deps.isBrowserContents(popup.webContents)) {
        popup.destroy();
        deps.log('popup-rejected');
        return;
      }
      popup.on('page-title-updated', (event) => event.preventDefault());
      popup.webContents.on('did-navigate', (_event, next) => popup.setTitle(popupTitle(next)));
      popup.setTitle(popupTitle(url));
      open.add(popup);
      popup.on('closed', () => open.delete(popup));
      popup.removeMenu();
      applyState(popup);
      if ((deps.parent?.() ?? win).isVisible()) popup.show();
    },
    closeAll,
    protect,
  };
}
