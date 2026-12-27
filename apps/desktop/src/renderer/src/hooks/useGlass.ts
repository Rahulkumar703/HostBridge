export type GlassMode = 'on' | 'off';

/** Mirrors glass on or off to `data-glass` on <html>; CSS falls back to solid surfaces. */
export function setGlass(next: GlassMode, root: HTMLElement = document.documentElement): void {
  root.dataset.glass = next;
}
