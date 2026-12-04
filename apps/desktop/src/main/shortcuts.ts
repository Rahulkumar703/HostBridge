import { DEFAULT_KEYMAP } from '@hostbridge/shared';

/** Default toggle key; the user's choice comes from the key map store. */
export const DEFAULT_TOGGLE_KEY = DEFAULT_KEYMAP.toggleWindow;

interface ShortcutRegistry {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

interface Hideable {
  isVisible(): boolean;
  hide(): void;
  show(): void;
  focus(): void;
  isMinimized(): boolean;
  restore(): void;
}

export interface ToggleShortcut {
  /** True while the toggle key is registered (the window may be hidden only then, FR-10). */
  readonly registered: boolean;
  /**
   * Switches to another key. If the new key cannot be registered, the old one is restored and
   * false is returned.
   */
  rebind(accelerator: string): boolean;
  /**
   * Registers the key again (after sleep or a screen lock Windows may have dropped it, or another
   * app released it). Returns whether the key is registered afterwards.
   */
  reregister(): boolean;
  /** Frees the key on quit. */
  unregister(): void;
}

/** Electron throws on a malformed accelerator and returns false on a conflict. Both mean "no". */
function tryRegister(registry: ShortcutRegistry, accelerator: string, cb: () => void): boolean {
  try {
    return registry.register(accelerator, cb);
  } catch {
    return false;
  }
}

/**
 * One key hides and shows the window (D-03). `registered` is true only when the key is
 * registered: the window may be hidden only while the key that brings it back works (FR-10).
 */
export function registerToggleShortcut(
  win: Hideable,
  registry: ShortcutRegistry,
  accelerator: string = DEFAULT_TOGGLE_KEY,
): ToggleShortcut {
  const toggle = (): void => {
    if (win.isVisible() && !win.isMinimized()) {
      win.hide();
    } else {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  };
  let current = accelerator;
  let registered = tryRegister(registry, current, toggle);

  return {
    get registered() {
      return registered;
    },
    rebind(next) {
      if (registered && next === current) return true;
      const previous = current;
      const hadPrevious = registered;
      if (hadPrevious) registry.unregister(previous);
      if (tryRegister(registry, next, toggle)) {
        current = next;
        registered = true;
        return true;
      }
      // Restore the old key so the window stays recoverable.
      registered = hadPrevious ? tryRegister(registry, previous, toggle) : false;
      return false;
    },
    reregister() {
      if (registered) registry.unregister(current);
      registered = tryRegister(registry, current, toggle);
      return registered;
    },
    unregister() {
      if (registered) registry.unregister(current);
      registered = false;
    },
  };
}
