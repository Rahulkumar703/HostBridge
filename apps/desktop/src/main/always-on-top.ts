interface TopWindow {
  isDestroyed(): boolean;
  setAlwaysOnTop(flag: boolean): void;
  isAlwaysOnTop(): boolean;
}

export interface AlwaysOnTop {
  /** True while the window stays above other windows. */
  get(): boolean;
  /** Turns it on or off at once and remembers the choice. Returns the state now in effect. */
  set(on: boolean): boolean;
}

/**
 * Keeps the window above other windows (a product choice, on by default). Electron's default level
 * for a window set this way is `floating` (above normal windows, below the taskbar on Windows), which
 * fits the tool window. Hiding and showing, and click-through, do not change it.
 */
export function createAlwaysOnTop(win: TopWindow, save: (on: boolean) => void): AlwaysOnTop {
  return {
    get: () => !win.isDestroyed() && win.isAlwaysOnTop(),
    set(on) {
      if (win.isDestroyed()) return false;
      win.setAlwaysOnTop(on);
      save(on);
      return win.isAlwaysOnTop();
    },
  };
}
