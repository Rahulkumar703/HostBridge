interface TopWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
  setAlwaysOnTop(flag: boolean, level?: 'screen-saver'): void;
  isAlwaysOnTop(): boolean;
  moveTop(): void;
}

/** Above full-screen windows and the taskbar on Windows; the default `floating` is not (Electron docs). */
const TOP_LEVEL = 'screen-saver' as const;

export interface AlwaysOnTop {
  /** True while the user wants the window above other windows (the choice, not what Windows did last). */
  get(): boolean;
  /** Turns it on or off at once and remembers the choice. Returns the state now in effect. */
  set(on: boolean): boolean;
  /**
   * Puts the window back above the others if the user wants it there. Windows can drop a window out
   * of the top band (another app went full screen or took the top, a lock or sleep); call this on
   * events that follow such a change. Does nothing when the choice is off or the window is hidden.
   */
  reassert(): void;
}

/**
 * Keeps the window above other windows (a product choice, on by default) at the `screen-saver` level,
 * so it also stays above full-screen windows (the default `floating` level does not). Click-through
 * does not change it.
 *
 * The choice is kept here, so Windows dropping the window out of the top band never turns the setting
 * off by itself: `get()` still answers "on", and `reassert()` puts the window back.
 */
export function createAlwaysOnTop(
  win: TopWindow,
  save: (on: boolean) => void,
  initial = true,
): AlwaysOnTop {
  let wanted = initial;
  return {
    get: () => !win.isDestroyed() && wanted,
    set(on) {
      if (win.isDestroyed()) return false;
      wanted = on;
      if (on) win.setAlwaysOnTop(true, TOP_LEVEL);
      else win.setAlwaysOnTop(false);
      if (on && win.isVisible()) win.moveTop();
      save(on);
      return wanted;
    },
    reassert() {
      if (!wanted || win.isDestroyed() || !win.isVisible()) return;
      // Always re-apply the level (the flag can still read "on" while the level was lowered).
      win.setAlwaysOnTop(true, TOP_LEVEL);
      win.moveTop(); // and above windows that took the top band after it
    },
  };
}
