/** Default toggle key (open question Q-12 on defaults; remapping comes later in M3). */
export const DEFAULT_TOGGLE_KEY = 'Control+\\';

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

/**
 * One key hides and shows the window (D-03). Returns true only when the key is registered:
 * the window may be hidden only while the key that brings it back works (FR-10).
 * The returned `unregister` frees the key on quit.
 */
export function registerToggleShortcut(
  win: Hideable,
  registry: ShortcutRegistry,
  accelerator: string = DEFAULT_TOGGLE_KEY,
): { registered: boolean; unregister(): void } {
  const registered = registry.register(accelerator, () => {
    if (win.isVisible() && !win.isMinimized()) {
      win.hide();
    } else {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  return { registered, unregister: () => registered && registry.unregister(accelerator) };
}
