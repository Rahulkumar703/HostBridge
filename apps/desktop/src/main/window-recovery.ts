import { MIN_WINDOW_OPACITY } from '@hostbridge/shared';
import { keepInside, type Rect } from './window-placement';

interface Placeable {
  isDestroyed(): boolean;
  isMaximized(): boolean;
  isFullScreen?(): boolean;
  getBounds(): Rect;
  setBounds(bounds: Rect): void;
}

interface Fadeable {
  isDestroyed(): boolean;
  getOpacity(): number;
  setOpacity(opacity: number): void;
}

/**
 * Brings the window back inside the work area of the screen it is on (a monitor was unplugged, or
 * the resolution or scale changed). A maximized or full screen window is managed by Windows. With
 * `keepReachable` a window the person moved past the edge may stay there. Returns true if moved.
 */
export function reclampToDisplay(
  win: Placeable,
  areaFor: (bounds: Rect) => Rect,
  keep: (bounds: Rect, area: Rect) => Rect = keepInside,
): boolean {
  if (win.isDestroyed() || win.isMaximized() || win.isFullScreen?.()) return false;
  const bounds = win.getBounds();
  const next = keep(bounds, areaFor(bounds));
  if (
    next.x === bounds.x &&
    next.y === bounds.y &&
    next.width === bounds.width &&
    next.height === bounds.height
  ) {
    return false;
  }
  win.setBounds(next);
  return true;
}

/** Makes sure the window is not too see-through to find again (FR-10). Returns true if changed. */
export function floorOpacity(win: Fadeable): boolean {
  if (win.isDestroyed() || win.getOpacity() >= MIN_WINDOW_OPACITY - 0.001) return false;
  win.setOpacity(MIN_WINDOW_OPACITY);
  return true;
}

/**
 * Runs `attempt`. If it reports failure, runs it once more after `delayMs` (Windows may still hold
 * the keys right after resume or unlock). `schedule` is injected for tests.
 */
export function retryOnce(
  attempt: () => boolean,
  delayMs: number,
  schedule: (fn: () => void, ms: number) => unknown = setTimeout,
): boolean {
  const ok = attempt();
  if (!ok) schedule(() => void attempt(), delayMs);
  return ok;
}
