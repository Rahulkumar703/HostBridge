/**
 * Content-Security-Policy for the app window (SEC-03).
 * Production is strict. Development additionally allows what the Vite dev server needs
 * (inline scripts and styles for hot reload, WebSocket to localhost).
 * Extend connect-src with the API and LiveKit origins when those features are added.
 */
export function buildCsp(dev: boolean): string {
  const inline = dev ? " 'unsafe-inline'" : '';
  const connect = dev ? ' ws://localhost:* http://localhost:*' : '';
  return [
    "default-src 'self'",
    `script-src 'self'${inline}`,
    `style-src 'self'${inline}`,
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    `connect-src 'self'${connect}`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
  ].join('; ');
}
