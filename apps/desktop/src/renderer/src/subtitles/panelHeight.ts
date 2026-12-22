/** Smallest drawer height in px. */
export const MIN_PANEL_HEIGHT = 104;
/** Space kept free at the very bottom so the drawer never touches the window edge. */
const EDGE_GAP = 8;

/**
 * The tallest the subtitle drawer can be: the measured height of its container minus what sits
 * below it (the control bar, which is 0 while the view is locked or a tile fills the window).
 */
export function computePanelMax(containerHeight: number, belowHeight: number): number {
  const free = containerHeight - Math.max(0, belowHeight) - EDGE_GAP;
  return Math.max(MIN_PANEL_HEIGHT, Math.round(Number.isFinite(free) ? free : MIN_PANEL_HEIGHT));
}

/**
 * The height to use after the available maximum changed. A drawer that filled the area keeps
 * filling it (so it reclaims space freed by locking); any other height only shrinks if it no
 * longer fits.
 */
export function followPanelMax(
  height: number,
  previousMax: number,
  nextMax: number,
  defaultHeight: number,
): number {
  const wasFull = height > defaultHeight && height >= previousMax - 4;
  if (wasFull) return nextMax;
  return Math.min(height, nextMax);
}
