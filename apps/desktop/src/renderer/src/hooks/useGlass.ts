export type GlassMode = 'on' | 'off';

let mode: GlassMode = 'on';

/** Current glass mode (in memory only; default 'on'). */
export function getGlass(): GlassMode {
  return mode;
}

/** Sets glass on or off and mirrors it to `data-glass` on <html>; CSS falls back to solid surfaces. */
export function setGlass(next: GlassMode, root: HTMLElement = document.documentElement): void {
  mode = next;
  root.dataset.glass = next;
}
