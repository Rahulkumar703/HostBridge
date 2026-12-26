import type { Session } from 'electron';

/** Its own saved session: website logins stay apart from the app's session (ADR-0033). */
export const BROWSER_PARTITION = 'persist:hb-browser';

type Log = (event: string, data?: Record<string, string>) => void;

/**
 * The user agent of a plain Chrome: without the "Electron/x" and app name products, which some
 * websites refuse. The app name sits between "(KHTML, like Gecko)" and "Chrome/".
 */
export function browserUserAgent(userAgent: string): string {
  return userAgent
    .replace(/(\(KHTML, like Gecko\) ).*?(?=Chrome\/)/, '$1')
    .replace(/ Electron\/\S+/, '');
}

export interface BrowserSession {
  /** The session, set up on first use: nothing is created for people who never open browser mode. */
  get(): Session;
  /** True if these contents belong to the browser session. Never creates the session. */
  owns(contents: { session: unknown }): boolean;
}

export function createBrowserSession(deps: {
  fromPartition(partition: string): Session;
  log: Log;
  /** The one rule for both permission handlers (see permissions.ts). */
  allows(
    contents: unknown,
    permission: string,
    isMainFrame: boolean,
    requestingUrl: string | undefined,
  ): boolean;
}): BrowserSession {
  let created: Session | null = null;
  return {
    get() {
      if (created) return created;
      const ses = deps.fromPartition(BROWSER_PARTITION);
      ses.setUserAgent(browserUserAgent(ses.getUserAgent()));
      // Permissions are refused except what `allows` lets through; devices and downloads never.
      ses.setPermissionRequestHandler((contents, permission, callback, details) => {
        const ok = deps.allows(contents, permission, details.isMainFrame, details.requestingUrl);
        if (!ok) deps.log('permission-denied', { permission });
        callback(ok);
      });
      ses.setPermissionCheckHandler((contents, permission, origin, details) =>
        deps.allows(contents, permission, details.isMainFrame, details.requestingUrl ?? origin),
      );
      ses.setDevicePermissionHandler(() => false);
      ses.on('will-download', (event) => {
        event.preventDefault();
        deps.log('download-cancelled');
      });
      created = ses;
      return ses;
    },
    owns: (contents) => created !== null && contents.session === created,
  };
}
