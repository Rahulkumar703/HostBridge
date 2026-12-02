/** A scheme and host (and optional port) only: no wildcards, spaces, semicolons or paths. */
const ORIGIN_PATTERN = /^(https?|wss?):\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;

/**
 * Content-Security-Policy for the app window (SEC-03).
 * Production is strict. Development additionally allows what the Vite dev server needs
 * (inline scripts and styles for hot reload, WebSocket to localhost).
 * `connectOrigins` are the exact API and LiveKit origins the page may talk to.
 */
export function buildCsp(dev: boolean, connectOrigins: readonly string[] = []): string {
  for (const origin of connectOrigins) {
    if (!ORIGIN_PATTERN.test(origin)) throw new Error('Invalid connect-src origin');
  }
  const inline = dev ? " 'unsafe-inline'" : '';
  const devConnect = dev ? ['ws://localhost:*', 'http://localhost:*'] : [];
  const connect = ["'self'", ...connectOrigins, ...devConnect].join(' ');
  return [
    "default-src 'self'",
    `script-src 'self'${inline}`,
    `style-src 'self'${inline}`,
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    `connect-src ${connect}`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
  ].join('; ');
}
