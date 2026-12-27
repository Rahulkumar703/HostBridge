import type { BrowserWindow, WebContents } from 'electron';

/** A private script world: the website cannot replace what runs there. */
export const EXIT_WORLD_ID = 1002;
const EXIT_SCRIPT = 'void (document.fullscreenElement && document.exitFullscreen())';

export interface WebsiteFullScreen {
  isOn(): boolean;
  /** A real click or key press on the website: remember whether the window is maximized. */
  beforeInput(): void;
  /** The website put the window into full screen. */
  entered(): void;
  /** The website left full screen itself. */
  left(): void;
  /** The website may not stay in full screen (closed, home, navigation, crash). */
  leave(contents: WebContents | null): void;
  /** The person asked: the window is not in full screen afterwards, whatever happened before. */
  exit(contents: WebContents | null): void;
}

/** Full screen asked for by a website. Electron switches the window; the app page does the layout. */
export function createFullScreen(
  /** The window the website is in now. */
  host: () => BrowserWindow,
  onChange: () => void,
): WebsiteFullScreen {
  let on = false;
  let wasMaximized = false;

  const exitWindow = (): void => {
    const win = host();
    if (!win.isDestroyed() && win.isFullScreen()) win.setFullScreen(false);
  };
  const finish = (): void => {
    on = false;
    exitWindow();
    const win = host();
    // A maximized window comes back maximized. Never on a hidden one: maximize() would show it.
    if (wasMaximized && !win.isDestroyed() && win.isVisible() && !win.isMinimized()) {
      if (!win.isMaximized()) win.maximize();
    }
    onChange();
  };
  const exitInPage = (contents: WebContents | null): void => {
    if (!contents || contents.isDestroyed()) return;
    void contents
      .executeJavaScriptInIsolatedWorld(EXIT_WORLD_ID, [{ code: EXIT_SCRIPT }])
      .catch(() => undefined);
  };

  return {
    isOn: () => on,
    beforeInput() {
      const win = host();
      if (!on && !win.isDestroyed() && !win.isFullScreen()) wasMaximized = win.isMaximized();
    },
    entered() {
      if (on) return;
      on = true;
      onChange();
    },
    left() {
      if (on) finish();
    },
    leave(contents) {
      if (!on) return;
      on = false; // first: Electron may report "left" while the next lines run
      exitInPage(contents);
      finish();
    },
    exit(contents) {
      exitInPage(contents);
      if (on) {
        on = false;
        finish();
      } else exitWindow();
    },
  };
}
