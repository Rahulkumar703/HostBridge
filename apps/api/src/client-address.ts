import type { Context } from 'hono';

/**
 * The address of the caller, for rate limiting and the audit trail. Behind a trusted proxy the
 * proxy's header is used (first value); otherwise the socket address of the Node server.
 * Returns null if unknown.
 *
 * Only set TRUSTED_PROXY_HEADER when a proxy that overwrites that header sits in front of the
 * API; otherwise a caller could choose their own address and escape the limits.
 */
export function clientAddress(c: Context, trustedHeader: string | null): string | null {
  if (trustedHeader) {
    const value = c.req.header(trustedHeader)?.split(',')[0]?.trim();
    return value || null;
  }
  // The Node adapter passes the raw request in `c.env.incoming`. Read it without importing the
  // adapter, so this module stays portable (backend rules).
  const env: unknown = c.env;
  if (typeof env === 'object' && env !== null && 'incoming' in env) {
    const incoming = (env as { incoming?: { socket?: { remoteAddress?: unknown } } }).incoming;
    const address = incoming?.socket?.remoteAddress;
    if (typeof address === 'string') return address;
  }
  return null;
}

/** A coarse prefix for the audit trail: IPv4 /24 or IPv6 /48. Never the full address. */
export function addressPrefix(address: string | null): string | null {
  if (!address) return null;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(address.replace(/^::ffff:/, ''));
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0/24`;
  if (address.includes(':')) {
    const groups = address.split(':').filter((group) => group !== '');
    return `${groups.slice(0, 3).join(':')}::/48`;
  }
  return null;
}
