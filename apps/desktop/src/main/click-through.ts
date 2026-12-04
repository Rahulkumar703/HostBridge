interface ClickThroughWindow {
  isVisible(): boolean;
  setIgnoreMouseEvents(ignore: boolean): void;
}

export interface ClickThrough {
  /** True while mouse clicks pass through the window. */
  get(): boolean;
  /**
   * Turns it on or off and returns the state now in effect. Turning it ON is refused while the
   * window is hidden or while the toggle key is not registered (the person could not turn it off
   * again). Turning it OFF always works.
   */
  set(on: boolean): boolean;
  toggle(): boolean;
}

/**
 * Click-through: every mouse click goes to the window behind (D-29). It is never saved, so the app
 * always starts normal, and it can always be switched off by the global toggle key or by starting
 * the app again from the Start Menu.
 */
export function createClickThrough(
  win: ClickThroughWindow,
  options: { canEnable(): boolean; onChange(on: boolean): void },
): ClickThrough {
  let on = false;
  const controller: ClickThrough = {
    get: () => on,
    set(next) {
      if (next === on) return on;
      if (next && (!win.isVisible() || !options.canEnable())) return on;
      on = next;
      win.setIgnoreMouseEvents(on);
      options.onChange(on);
      return on;
    },
    toggle: () => controller.set(!on),
  };
  return controller;
}
