import type { Keymap } from '@hostbridge/shared';
import { stepOpacity } from './window-opacity';
import {
  keepInside,
  nextCorner,
  nextSize,
  nudge,
  placeExactly,
  sameSize,
  type Rect,
} from './window-placement';

/** The window actions that have a global key (the hide/show toggle has its own module). */
export const WINDOW_KEY_ACTIONS = [
  'moveToCorner',
  'cycleSize',
  'nudgeLeft',
  'nudgeRight',
  'nudgeUp',
  'nudgeDown',
  'opacityUp',
  'opacityDown',
  'toggleClickThrough',
  'toggleCaptureVisibility',
  'pauseOnTopForScreenshot',
  'browserScrollUp',
  'browserScrollDown',
  'browserSendScreen',
] as const;
export type WindowKeyAction = (typeof WINDOW_KEY_ACTIONS)[number];

export function isWindowKeyAction(action: string): action is WindowKeyAction {
  return (WINDOW_KEY_ACTIONS as readonly string[]).includes(action);
}

interface ShortcutRegistry {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

interface MovableWindow {
  isVisible(): boolean;
  isMinimized(): boolean;
  isFullScreen?(): boolean;
  getBounds(): Rect;
  setBounds(bounds: Rect): void;
  getOpacity(): number;
  setOpacity(opacity: number): void;
}

export interface WindowKeys {
  /** Switches one action to another key; the old key is restored (and false returned) on failure. */
  rebind(action: WindowKeyAction, accelerator: string): boolean;
  /** True while this action's key is registered. */
  isBound(action: WindowKeyAction): boolean;
  /**
   * Switches one mapping on or off. Off frees its key. On registers it; false (and the mapping stays
   * off) if another app owns the key.
   */
  setEnabled(action: WindowKeyAction, enabled: boolean): boolean;
  /** Registers every enabled window key again (after sleep or a screen lock). */
  reregister(): void;
  unregister(): void;
}

/**
 * Global keys that move, resize and fade the window (D-21): next corner, next preset size, nudge in
 * four directions, more or less opaque. They do nothing while the window is hidden or minimized. A key that another
 * app already owns is simply not registered; these keys are a convenience, not recovery (that is
 * the hide/show key's job).
 */
export function registerWindowKeys(
  win: MovableWindow,
  registry: ShortcutRegistry,
  workAreaOf: (bounds: Rect) => Rect,
  keymap: Keymap,
  onOpacityChange: (opacity: number) => void = () => undefined,
  onToggleClickThrough: () => void = () => undefined,
  extra: {
    onToggleCaptureVisibility?: () => void;
    /** Lowers the window for a screenshot, or puts it back. */
    onPauseOnTopForScreenshot?: () => void;
    /** Scrolls the website in the browser; does nothing when none is on screen. */
    onBrowserScroll?: (direction: 'up' | 'down') => void;
    /** Sends a picture of the screen to ChatGPT in the browser. */
    onBrowserSendScreen?: () => void;
    /** The browser's own window while it is shown: it moves and fades with the main one. */
    other?: () => MovableWindow | null;
    onOtherMoved?: () => void;
    /** Mappings that start switched off; a missing entry means on. */
    enabled?: Partial<Record<WindowKeyAction, boolean>>;
  } = {},
): WindowKeys {
  const disabled = new Set<WindowKeyAction>(
    WINDOW_KEY_ACTIONS.filter((action) => extra.enabled?.[action] === false),
  );
  /** The size the last key press gave; rounding must not add up over many presses. */
  const given = new WeakMap<MovableWindow, Rect>();
  // A website's full screen keeps the whole screen: moving or resizing waits.
  const canMove = (one: MovableWindow): boolean =>
    one.isVisible() && !one.isMinimized() && !one.isFullScreen?.();
  const place = (one: MovableWindow, move: (bounds: Rect, area: Rect) => Rect): void => {
    const bounds = one.getBounds();
    const last = given.get(one);
    const size = last && sameSize(last, bounds) ? last : bounds;
    const next = move({ ...bounds, width: size.width, height: size.height }, workAreaOf(bounds));
    given.set(one, next);
    placeExactly(one, next);
  };
  const movableOther = (): MovableWindow | null => {
    const other = extra.other?.() ?? null;
    return other && canMove(other) ? other : null;
  };
  /** Both windows go one step the same way. */
  const step = (dx: -1 | 0 | 1, dy: -1 | 0 | 1) => (): void => {
    if (canMove(win)) place(win, (b, a) => nudge(b, a, dx, dy));
    const other = movableOther();
    if (!other) return;
    place(other, (b, a) => nudge(b, a, dx, dy));
    extra.onOtherMoved?.();
  };
  /** The browser window keeps its place beside the main one, as far as the screen allows. */
  const corner = (): void => {
    const other = movableOther();
    if (!canMove(win)) {
      if (other) place(other, nextCorner);
    } else {
      const from = win.getBounds();
      place(win, nextCorner);
      const to = given.get(win) ?? from;
      if (other)
        place(other, (b, a) =>
          keepInside({ ...b, x: b.x + to.x - from.x, y: b.y + to.y - from.y }, a),
        );
    }
    if (other) extra.onOtherMoved?.();
  };
  const changeOpacity = (direction: 1 | -1) => (): void => {
    if ((!win.isVisible() || win.isMinimized()) && !extra.other?.()) return;
    const next = stepOpacity(win.getOpacity(), direction);
    win.setOpacity(next);
    onOpacityChange(next);
  };
  const handlers: Record<WindowKeyAction, () => void> = {
    // Works in every state: it must be able to turn click-through OFF while the window is hidden.
    toggleClickThrough: () => onToggleClickThrough(),
    // Works in every state: it only changes whether other apps can capture the window.
    toggleCaptureVisibility: () => extra.onToggleCaptureVisibility?.(),
    // Works in every state (hidden, blurred): it never changes visibility or focus.
    pauseOnTopForScreenshot: () => extra.onPauseOnTopForScreenshot?.(),
    browserScrollUp: () => extra.onBrowserScroll?.('up'),
    browserScrollDown: () => extra.onBrowserScroll?.('down'),
    browserSendScreen: () => extra.onBrowserSendScreen?.(),
    opacityUp: changeOpacity(1),
    opacityDown: changeOpacity(-1),
    moveToCorner: corner,
    cycleSize: () => {
      if (canMove(win)) place(win, nextSize);
    },
    nudgeLeft: step(-1, 0),
    nudgeRight: step(1, 0),
    nudgeUp: step(0, -1),
    nudgeDown: step(0, 1),
  };
  const bound = new Map<WindowKeyAction, string>();
  /** The key each action should have, even if registering it failed (another app may free it). */
  const wanted = new Map<WindowKeyAction, string>(
    WINDOW_KEY_ACTIONS.map((action) => [action, keymap[action]]),
  );

  const tryRegister = (action: WindowKeyAction, accelerator: string): boolean => {
    if (disabled.has(action)) return false;
    try {
      if (!registry.register(accelerator, handlers[action])) return false;
    } catch {
      return false;
    }
    bound.set(action, accelerator);
    return true;
  };

  for (const action of WINDOW_KEY_ACTIONS) tryRegister(action, keymap[action]);

  const unregisterAll = (): void => {
    for (const accelerator of bound.values()) registry.unregister(accelerator);
    bound.clear();
  };

  return {
    setEnabled(action, enabled) {
      if (!enabled) {
        disabled.add(action);
        const accelerator = bound.get(action);
        if (accelerator !== undefined) registry.unregister(accelerator);
        bound.delete(action);
        return true;
      }
      disabled.delete(action);
      if (bound.has(action)) return true;
      if (tryRegister(action, wanted.get(action) as string)) return true;
      disabled.add(action);
      return false;
    },
    rebind(action, accelerator) {
      if (disabled.has(action)) {
        // Off: nothing to register or conflict with; the key is used when it is switched on.
        wanted.set(action, accelerator);
        return true;
      }
      const previous = bound.get(action);
      if (previous === accelerator) return true;
      if (previous !== undefined) {
        registry.unregister(previous);
        bound.delete(action);
      }
      if (tryRegister(action, accelerator)) {
        wanted.set(action, accelerator);
        return true;
      }
      if (previous !== undefined) tryRegister(action, previous);
      return false;
    },
    isBound: (action) => bound.has(action),
    reregister() {
      unregisterAll();
      for (const [action, accelerator] of wanted) tryRegister(action, accelerator);
    },
    unregister: unregisterAll,
  };
}
