import type { BrowserWindow } from 'electron';
import type { BrowserBounds } from '@hostbridge/shared';

export type Rect = NonNullable<BrowserBounds>;

/** A view never reaches outside the window. */
export function clampToContent(win: BrowserWindow, rect: Rect): Rect {
  const content = win.getContentBounds();
  const x = Math.min(rect.x, content.width);
  const y = Math.min(rect.y, content.height);
  return {
    x,
    y,
    width: Math.min(rect.width, content.width - x),
    height: Math.min(rect.height, content.height - y),
  };
}
