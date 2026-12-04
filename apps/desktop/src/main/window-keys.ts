import type { Keymap } from '@hostbridge/shared';
import { stepOpacity } from './window-opacity';
import { nextCorner, nextSize, nudge, type Rect } from './window-placement';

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
  /** Registers every window key again (after sleep or a screen lock). */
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
): WindowKeys {
  const apply = (move: (bounds: Rect, area: Rect) => Rect) => (): void => {
    if (!win.isVisible() || win.isMinimized()) return;
    const bounds = win.getBounds();
    win.setBounds(move(bounds, workAreaOf(bounds)));
  };
  const changeOpacity = (direction: 1 | -1) => (): void => {
    if (!win.isVisible() || win.isMinimized()) return;
    const next = stepOpacity(win.getOpacity(), direction);
    win.setOpacity(next);
    onOpacityChange(next);
  };
  const handlers: Record<WindowKeyAction, () => void> = {
    // Works in every state: it must be able to turn click-through OFF while the window is hidden.
    toggleClickThrough: () => onToggleClickThrough(),
    opacityUp: changeOpacity(1),
    opacityDown: changeOpacity(-1),
    moveToCorner: apply(nextCorner),
    cycleSize: apply(nextSize),
    nudgeLeft: apply((b, a) => nudge(b, a, -1, 0)),
    nudgeRight: apply((b, a) => nudge(b, a, 1, 0)),
    nudgeUp: apply((b, a) => nudge(b, a, 0, -1)),
    nudgeDown: apply((b, a) => nudge(b, a, 0, 1)),
  };
  const bound = new Map<WindowKeyAction, string>();
  /** The key each action should have, even if registering it failed (another app may free it). */
  const wanted = new Map<WindowKeyAction, string>(
    WINDOW_KEY_ACTIONS.map((action) => [action, keymap[action]]),
  );

  const tryRegister = (action: WindowKeyAction, accelerator: string): boolean => {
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
    rebind(action, accelerator) {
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
