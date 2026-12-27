interface ProtectableWindow {
  setContentProtection(enable: boolean): void;
}

export interface CaptureVisibility {
  /** True while the window is hidden from screen capture. */
  get(): boolean;
  /** Hides (true) or shows (false) the window in screen capture, remembers it, tells listeners. */
  set(hidden: boolean): boolean;
  toggle(): boolean;
  /** Applies the remembered state to the window again (window creation, show). */
  reapply(): void;
  /** Called whenever the state changes. Returns an unsubscribe. */
  subscribe(listener: (hidden: boolean) => void): () => void;
}

/**
 * Whether other apps can capture this app's own window (Electron content protection; on Windows 10
 * 2004 and later the window is removed from capture entirely, older Windows shows a black window).
 * The browser's and the captions' own windows follow it (ADR-0039). The state is always shown in the UI; nothing is hidden from the user.
 */
export function createCaptureVisibility(
  win: ProtectableWindow,
  initial: boolean,
  save: (hidden: boolean) => void,
): CaptureVisibility {
  let hidden = initial;
  const listeners = new Set<(hidden: boolean) => void>();
  win.setContentProtection(hidden);
  const control: CaptureVisibility = {
    get: () => hidden,
    set(next) {
      win.setContentProtection(next);
      if (next !== hidden) {
        hidden = next;
        save(hidden);
        for (const listener of listeners) listener(hidden);
      }
      return hidden;
    },
    toggle: () => control.set(!hidden),
    reapply: () => win.setContentProtection(hidden),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return control;
}
