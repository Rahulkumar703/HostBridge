import { app, session, type WebContents } from 'electron';
import type { RuntimeConfig } from './config';
import { buildCsp } from './csp';
import { getDevUrl, isAllowedPermission, isTrustedUrl } from './trust';

/** Session-wide security: permissions, CSP header, navigation and new-window rules. */
export function applySecurity(
  config: RuntimeConfig,
  /** True only while the user has switched desktop notifications on (ADR-0029); off by default. */
  notificationsOn: () => boolean = () => false,
  /** Browser mode's websites (ADR-0033): recognised by their session, never by address. */
  browser?: { owns(contents: WebContents): boolean; guard(contents: WebContents): void },
  /** The app window's own page. Other pages of the app (the captions view) get no permission. */
  isAppWindow: (contents: WebContents | null) => boolean = () => true,
): void {
  const devUrl = getDevUrl(app.isPackaged);
  const ses = session.defaultSession;

  // Deny everything except camera/mic and display capture for the app's own pages (SEC-04), plus
  // 'notifications' for the app's own pages while the user setting is on (ADR-0029).
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(
      isAppWindow(contents) &&
        isAllowedPermission(permission, details.requestingUrl, devUrl, notificationsOn()),
    );
  });
  ses.setPermissionCheckHandler(
    (contents, permission, requestingOrigin) =>
      isAppWindow(contents) &&
      isAllowedPermission(permission, requestingOrigin, devUrl, notificationsOn()),
  );

  // CSP for the app's own pages (SEC-03).
  const csp = buildCsp(!app.isPackaged, config.connectOrigins);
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
    // Website contents get their own rules (http and https only). Everything else stays locked.
    if (browser?.owns(contents)) {
      browser.guard(contents);
      return;
    }

    // Any frame may only ever navigate to the app itself, including after redirects.
    const blockUntrusted = (event: { url: string; preventDefault(): void }): void => {
      if (!isTrustedUrl(event.url, devUrl)) event.preventDefault();
    };
    contents.on('will-navigate', blockUntrusted);
    contents.on('will-frame-navigate', blockUntrusted);
    contents.on('will-redirect', blockUntrusted);

    // No new windows, ever. The UI has no external links yet; when it does, they go through a
    // dedicated IPC method called from a click handler, not through window.open.
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
}
