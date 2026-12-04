import { APP_LINK_SCHEME, parseJoinLink } from '@hostbridge/shared';

/** The room code in the first `hostbridge://` argument of a command line, or null. */
export function findJoinCode(argv: readonly string[]): string | null {
  const arg = argv.find((a) => a.toLowerCase().startsWith(`${APP_LINK_SCHEME}://`));
  return arg === undefined ? null : parseJoinLink(arg);
}

export interface AppLinkService {
  /** Looks for a join link in a command line (cold start or `second-instance`). */
  handleArgv(argv: readonly string[]): void;
  /** The link that arrived before the UI asked, once. After this call links are sent live. */
  takePending(): string | null;
}

/**
 * Hands join links to the UI. A link that arrives before the UI is ready waits until the UI asks
 * for it; later links are sent at once. The UI only fills in the join screen with the code (D-10).
 */
export function createAppLinkService(send: (code: string) => void): AppLinkService {
  let pending: string | null = null;
  let uiReady = false;
  return {
    handleArgv(argv) {
      const code = findJoinCode(argv);
      if (code === null) return;
      if (uiReady) send(code);
      else pending = code;
    },
    takePending() {
      uiReady = true;
      const code = pending;
      pending = null;
      return code;
    },
  };
}
