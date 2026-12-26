/** True only for http and https addresses: the only ones the website view may open (ADR-0033). */
export function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** Never opened and never turned into a search, however they are typed. */
const BLOCKED_SCHEMES = new Set([
  'about',
  'app',
  'blob',
  'chrome',
  'data',
  'file',
  'hostbridge',
  'javascript',
  'vbscript',
  'view-source',
]);
/** `name:123` is a host with a port ("localhost:3000"), not a scheme. */
const HOST_WITH_PORT = /^[^\s/:?#@]+:\d{1,5}(?:[/?#]|$)/;
const LOCAL_HOST = /^(?:localhost|(?:\d{1,3}\.){3}\d{1,3})(?::\d{1,5})?$/i;
/** A dotted name ending in letters, with an optional port; or any single name with a port. */
const BARE_HOST =
  /^(?:(?:[\p{L}\p{N}_-]+\.)+(?:\p{L}{2,}|xn--[a-z0-9-]+)(?::\d{1,5})?|[\p{L}\p{N}-]+:\d{1,5})$/iu;

const searchUrl = (text: string): { url: string } => ({
  url: `https://www.google.com/search?q=${encodeURIComponent(text)}`,
});

/**
 * What the person typed in the address bar: an address, or words to search for. Null if it is an
 * address that may not be opened.
 */
export function parseAddress(typed: string): { url: string } | null {
  const text = typed.trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return isWebUrl(text) ? { url: text } : null;
  const scheme = HOST_WITH_PORT.test(text) ? null : /^([a-z][a-z0-9+.-]*):(\s?)/i.exec(text);
  if (scheme) {
    // "error: cannot find module" is a search; anything that looks like another scheme is refused.
    const words = scheme[2] !== '' && !BLOCKED_SCHEMES.has((scheme[1] ?? '').toLowerCase());
    return words ? searchUrl(text) : null;
  }
  if (!/\s/.test(text)) {
    const host = text.split(/[/?#]/, 1)[0] ?? '';
    const prefix = LOCAL_HOST.test(host) ? 'http://' : BARE_HOST.test(host) ? 'https://' : null;
    if (prefix && isWebUrl(prefix + text)) return { url: prefix + text };
  }
  return searchUrl(text);
}

/**
 * A website that stands in for the app's home page, or null (the app page draws the home page).
 * Only an app that is NOT packaged may set it, with the HOSTBRIDGE_BROWSER_HOME environment
 * variable, so tests never open a real site.
 */
export function resolveHomeUrl(isPackaged: boolean, override: string | undefined): string | null {
  return !isPackaged && override && isWebUrl(override) ? override : null;
}
