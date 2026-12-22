import { APP_HOST, APP_SCHEME } from '@hostbridge/shared';

/** Camera/microphone and screen capture are always allowed for the app origin (SEC-04). */
const ALLOWED_PERMISSIONS = new Set(['media', 'display-capture']);

/**
 * True if `value` is a page of this app: the packaged custom origin (app://hostbridge), or,
 * only when a dev server URL is given (never in a packaged build), that dev server.
 * Compares protocol and host, because Node reports an opaque origin for custom schemes.
 */
export function isTrustedUrl(value: string, devUrl?: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol === `${APP_SCHEME}:` && url.host === APP_HOST) return true;
  if (devUrl) {
    try {
      const dev = new URL(devUrl);
      return url.protocol === dev.protocol && url.host === dev.host;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * `notificationsOn` is the user's Settings choice (ADR-0029). It opens exactly one more permission,
 * 'notifications', and only for the app's own origin; it never widens anything else.
 */
export function isAllowedPermission(
  permission: string,
  url: string,
  devUrl?: string,
  notificationsOn = false,
): boolean {
  const allowed =
    ALLOWED_PERMISSIONS.has(permission) || (permission === 'notifications' && notificationsOn);
  return allowed && isTrustedUrl(url, devUrl);
}

/** The dev server URL, but only when the app is not packaged. */
export function getDevUrl(
  isPackaged: boolean,
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  return isPackaged ? undefined : env['ELECTRON_RENDERER_URL'];
}

export interface SenderInfo {
  /** The IPC event came from the app window's own web contents. */
  sameWebContents: boolean;
  /** The IPC event came from that window's main frame (not an iframe). */
  isMainFrame: boolean;
  /** Origin of the sending frame, or null if the frame is gone. */
  origin: string | null;
}

export function isTrustedSender(info: SenderInfo, devUrl?: string): boolean {
  return (
    info.sameWebContents &&
    info.isMainFrame &&
    info.origin !== null &&
    isTrustedUrl(info.origin, devUrl)
  );
}
