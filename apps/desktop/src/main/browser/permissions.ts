/** How long after a real click or key press the website may use a permission (ms). */
export const INPUT_WINDOW_MS = 5000;

export interface PermissionFacts {
  permission: string;
  /** Browser mode is open and the website view is on screen. */
  visible: boolean;
  /** The request comes from the view itself: not a pop-up, not a worker. */
  ownContents: boolean;
  isMainFrame: boolean;
  requestingUrl: string | undefined;
  /** True only for tests (not packaged, local test home page): http on 127.0.0.1 counts too. */
  allowLocalHttp: boolean;
  focused: boolean;
  /** When a real click or key press last reached the view; null if none. */
  inputAt: number | null;
  now: number;
}

function secureEnough(url: string | undefined, allowLocalHttp: boolean): boolean {
  try {
    const { protocol, hostname } = new URL(url ?? '');
    if (protocol === 'https:') return true;
    return allowLocalHttp && protocol === 'http:' && hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

/**
 * The two permissions a website can get, both only right after the person clicked or typed in it:
 * writing plain, sanitised content to the clipboard ("Copy" buttons, main frame only) and full
 * screen (a video; sub-frames too, Chromium enforces the frame's own `allow` attribute).
 * Everything else, reading the clipboard included, is refused.
 */
export function allowPermission(facts: PermissionFacts): boolean {
  const clipboard = facts.permission === 'clipboard-sanitized-write' && facts.isMainFrame === true;
  return (
    (clipboard || facts.permission === 'fullscreen') &&
    facts.visible &&
    facts.ownContents &&
    secureEnough(facts.requestingUrl, facts.allowLocalHttp) &&
    facts.focused &&
    facts.inputAt !== null &&
    facts.now - facts.inputAt >= 0 &&
    facts.now - facts.inputAt <= INPUT_WINDOW_MS
  );
}
