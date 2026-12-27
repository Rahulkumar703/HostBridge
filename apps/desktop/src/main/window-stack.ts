interface StackedWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
  isFocused(): boolean;
  setAlwaysOnTop(flag: boolean, level?: 'screen-saver'): void;
  moveTop(): void;
  on(event: 'focus' | 'blur', listener: () => void): unknown;
}

interface MainOnTop {
  get(): boolean;
  reassert(): void;
}

export interface WindowStack {
  get(): boolean;
  /** Both windows go back above other apps; the one that was used last stays in front. */
  reassert(): void;
  /** The main window or the browser's own window has the focus. */
  focused(): boolean;
  /** The browser's own window was made (ADR-0039). */
  add(browser: StackedWindow): void;
}

/**
 * The order of the main window and the browser's own window. The main window goes back on top
 * whenever it loses the focus; without this it also did so when the click was on the browser.
 */
export function createWindowStack(
  win: StackedWindow,
  mainOnTop: MainOnTop,
  /** The app got the focus, or one of the two windows lost it (the other may have it now). */
  on: { focus(): void; blur(): void },
): WindowStack {
  let browser: StackedWindow | null = null;
  let browserInFront = false;
  const usable = (): StackedWindow | null =>
    browser && !browser.isDestroyed() && browser.isVisible() ? browser : null;
  const raiseBrowser = (): void => {
    const target = usable();
    if (!target || !mainOnTop.get()) return;
    target.setAlwaysOnTop(true, 'screen-saver');
    target.moveTop();
  };
  win.on('focus', () => {
    browserInFront = false;
    on.focus();
    mainOnTop.reassert();
  });
  win.on('blur', on.blur);
  return {
    get: mainOnTop.get,
    reassert() {
      if (!browserInFront) raiseBrowser();
      mainOnTop.reassert();
      if (browserInFront) raiseBrowser();
    },
    focused: () => (!win.isDestroyed() && win.isFocused()) || (usable()?.isFocused() ?? false),
    add(created) {
      browser = created;
      created.on('focus', () => {
        if (browser !== created) return;
        browserInFront = true;
        on.focus();
        raiseBrowser();
      });
      created.on('blur', () => {
        if (browser === created) on.blur();
      });
    },
  };
}
