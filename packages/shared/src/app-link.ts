import { roomCodeSchema } from './room-code';

/** The custom link scheme, without `://` (D-10, ADR-0007). */
export const APP_LINK_SCHEME = 'hostbridge';

/** Links longer than this are refused before parsing. A real link is about 30 characters. */
const MAX_LINK_LENGTH = 100;

/** The parts of the WHATWG `URL` this file uses (the package has no DOM or Node typings). */
interface ParsedUrl {
  protocol: string;
  hostname: string;
  username: string;
  password: string;
  port: string;
  search: string;
  hash: string;
  pathname: string;
}
const UrlConstructor = (globalThis as { URL?: new (input: string) => ParsedUrl }).URL;

/**
 * The room code in a `hostbridge://join/<CODE>` link, or null. Strict on purpose: any other host,
 * user info, port, query, fragment, extra path or escaped character means "not a link for us".
 * A link only ever fills in the join screen; it never joins or changes anything (D-10).
 * The code is upper-cased, because chat apps and mail clients sometimes lower-case links.
 */
export function parseJoinLink(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_LINK_LENGTH) return null;
  if (!UrlConstructor) return null;
  let url: ParsedUrl;
  try {
    url = new UrlConstructor(raw);
  } catch {
    return null;
  }
  if (url.protocol !== `${APP_LINK_SCHEME}:` || url.hostname !== 'join') return null;
  if (url.username || url.password || url.port || url.search || url.hash) return null;
  const match = /^\/([^/]+)\/?$/.exec(url.pathname);
  if (!match?.[1]) return null;
  const code = roomCodeSchema.safeParse(match[1].toUpperCase());
  return code.success ? code.data : null;
}

/**
 * The invite link for a room: `hostbridge://join/<CODE>`. The code must be a valid room code (the
 * same check `parseJoinLink` uses), so the result always round-trips through the parser.
 */
export function buildJoinLink(code: string): string | null {
  const parsed = roomCodeSchema.safeParse(code.toUpperCase());
  return parsed.success ? `${APP_LINK_SCHEME}://join/${parsed.data}` : null;
}
