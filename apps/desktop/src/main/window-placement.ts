export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Space kept between the window and the screen edge when it snaps to a corner. */
export const CORNER_MARGIN = 16;
/** How far one nudge key press moves the window. */
export const NUDGE_STEP = 40;
/** How much of a window that was moved past the edge stays on the screen, so it can be found. */
export const REACHABLE = 80;
/** Preset window sizes, smallest first (the app minimum is 640 x 420). */
export const SIZE_PRESETS: readonly { width: number; height: number }[] = [
  { width: 640, height: 420 },
  { width: 960, height: 640 },
  { width: 1280, height: 800 },
];

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max));

/** Keeps the whole window inside the work area (as far as its size allows). */
export function keepInside(bounds: Rect, area: Rect): Rect {
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    width,
    height,
    x: clamp(bounds.x, area.x, area.x + area.width - width),
    y: clamp(bounds.y, area.y, area.y + area.height - height),
  };
}

/**
 * Moves to the next screen corner, clockwise: top-left, top-right, bottom-right, bottom-left.
 * The current corner is the one nearest the window's center.
 */
export function nextCorner(bounds: Rect, area: Rect): Rect {
  const right = bounds.x + bounds.width / 2 > area.x + area.width / 2;
  const bottom = bounds.y + bounds.height / 2 > area.y + area.height / 2;
  const current = bottom ? (right ? 2 : 3) : right ? 1 : 0;
  const next = (current + 1) % 4;
  const toRight = next === 1 || next === 2;
  const toBottom = next === 2 || next === 3;
  const fitted = keepInside(bounds, area);
  return {
    ...fitted,
    x: toRight ? area.x + area.width - fitted.width - CORNER_MARGIN : area.x + CORNER_MARGIN,
    y: toBottom ? area.y + area.height - fitted.height - CORNER_MARGIN : area.y + CORNER_MARGIN,
  };
}

/** Lets the window hang past the edges, with a strip left on the screen. Never resizes it. */
export function keepReachable(bounds: Rect, area: Rect): Rect {
  return {
    ...bounds,
    x: clamp(bounds.x, area.x + REACHABLE - bounds.width, area.x + area.width - REACHABLE),
    y: clamp(bounds.y, area.y + REACHABLE - bounds.height, area.y + area.height - REACHABLE),
  };
}

/** Moves by one step in the given direction, also past the edge of the screen. */
export function nudge(bounds: Rect, area: Rect, dx: -1 | 0 | 1, dy: -1 | 0 | 1): Rect {
  return keepReachable(
    { ...bounds, x: bounds.x + dx * NUDGE_STEP, y: bounds.y + dy * NUDGE_STEP },
    area,
  );
}

/** Sizes that differ by less than this are the same size, rounded for another place on the screen. */
const ROUNDING = 4;
export const sameSize = (a: Rect, b: Rect): boolean =>
  Math.abs(a.width - b.width) <= ROUNDING && Math.abs(a.height - b.height) <= ROUNDING;

/**
 * Places the window at exactly this size. With a screen scale like 125%, Windows rounds the size up
 * a little on every call, so a window that is only moved would grow with each key press.
 */
export function placeExactly(
  win: { getBounds(): Rect; setBounds(bounds: Rect): void },
  next: Rect,
): void {
  win.setBounds(next);
  const got = win.getBounds();
  const width = got.width - next.width;
  const height = got.height - next.height;
  if (width === 0 && height === 0) return;
  win.setBounds({ ...next, width: next.width - width, height: next.height - height });
}

/**
 * Next preset size: the first one bigger than the window, or back to the smallest after the
 * largest. Presets bigger than the work area are skipped. Stays inside the screen.
 */
export function nextSize(bounds: Rect, area: Rect): Rect {
  const fitting = SIZE_PRESETS.filter((p) => p.width <= area.width && p.height <= area.height);
  const presets = fitting.length > 0 ? fitting : [SIZE_PRESETS[0] as (typeof SIZE_PRESETS)[number]];
  const next = presets.find((p) => p.width > bounds.width + 8) ?? (presets[0] as Rect);
  return keepInside({ x: bounds.x, y: bounds.y, width: next.width, height: next.height }, area);
}
