import { app, session, shell } from 'electron';
import { buildCsp } from './csp';
import { getDevUrl, isAllowedPermission, isTrustedUrl } from './trust';

/** Session-wide security: permissions, CSP header, navigation and new-window rules. */
export function applySecurity(): void {
  const devUrl = getDevUrl(app.isPackaged);
  const ses = session.defaultSession;

  // Deny everything except camera/mic and display capture for the app's own pages (SEC-04).
  ses.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    callback(isAllowedPermission(permission, details.requestingUrl, devUrl));
  });
  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) =>
    isAllowedPermission(permission, requestingOrigin, devUrl),
  );

  // CSP for the app's own pages (SEC-03).
  const csp = buildCsp(!app.isPackaged);
  ses.webRequest.onHeadersReceived((details, callback) => {
    if (isTrustedUrl(details.url, devUrl)) {
      callback({
        responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] },
      });
    } else {
      callback({ responseHeaders: details.responseHeaders });
    }
  });

  app.on('web-contents-created', (_event, contents) => {
    // The window may only ever show the app itself.
    contents.on('will-navigate', (event, url) => {
      if (!isTrustedUrl(url, devUrl)) event.preventDefault();
    });
    // No new windows. https links open in the user's default browser.
    contents.setWindowOpenHandler(({ url }) => {
      openExternalSafely(url);
      return { action: 'deny' };
    });
  });
}

function openExternalSafely(url: string): void {
  try {
    if (new URL(url).protocol === 'https:') void shell.openExternal(url);
  } catch {
    // Invalid URL: ignore.
  }
}
