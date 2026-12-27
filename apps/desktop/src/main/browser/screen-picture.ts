import { desktopCapturer, screen, type BrowserWindow } from 'electron';
import type { CaptureVisibility } from '../capture-visibility';

/** ChatGPT makes larger pictures smaller anyway. */
const MAX_SIDE_PX = 2048;
const JPEG_QUALITY = 90;
/** Windows needs a moment to leave the window out. */
const HIDE_MS = 150;

/** The size of a picture of a screen, in real pixels, at most MAX_SIDE_PX on its longer side. */
export function pictureSize(display: {
  size: { width: number; height: number };
  scaleFactor: number;
}): { width: number; height: number } {
  const width = display.size.width * display.scaleFactor;
  const height = display.size.height * display.scaleFactor;
  const scale = Math.min(1, MAX_SIDE_PX / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * One picture of the screen the mouse is on, as a JPEG in base64, or null. Only ever taken for a key
 * press. HostBridge itself is left out: it often lies over what the picture is about.
 */
export async function takeScreenPicture(
  win: BrowserWindow,
  captureVisibility: CaptureVisibility,
  /** Pop-ups of a website (a sign-in) and detached windows: they are left out like the window itself. */
  /** False: back to what they were. */
  hidePopups: (hidden: boolean) => void = () => undefined,
): Promise<string | null> {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  if (!captureVisibility.get()) {
    win.setContentProtection(true);
    hidePopups(true);
    await new Promise((resolve) => setTimeout(resolve, HIDE_MS));
  }
  try {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: pictureSize(display),
    });
    const source =
      sources.find((s) => s.display_id === String(display.id)) ??
      (sources.length === 1 ? sources[0] : undefined);
    if (!source || source.thumbnail.isEmpty()) return null;
    return source.thumbnail.toJPEG(JPEG_QUALITY).toString('base64');
  } finally {
    if (!win.isDestroyed()) captureVisibility.reapply();
    hidePopups(false);
  }
}
