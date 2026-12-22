import { MAX_SAVED_SERVERS, serverAddressSchema } from '@hostbridge/shared';

/** Default ports of a HostBridge server (same as the desktop app, ADR-0023). */
export const DEFAULT_API_PORT = 8787;

export interface SavedServer {
  id: string;
  address: string;
}

/** The API address for a typed server address ("100.64.0.5" or "host:8787"). Null if invalid. */
export function apiUrlFor(address: string): string | null {
  const parsed = serverAddressSchema.safeParse(address);
  if (!parsed.success) return null;
  const match = /^(.+?)(?::(\d{1,5}))?$/.exec(parsed.data);
  const host = match?.[1];
  const port = match?.[2] === undefined ? DEFAULT_API_PORT : Number(match[2]);
  if (!host || port < 1 || port > 65535) return null;
  return `http://${host}:${port}`;
}

/** Stable id from the address (same idea as the desktop: "srv-" plus a hash). */
export function serverIdFor(address: string): string {
  let hash = 0x811c9dc5;
  for (const char of address.trim().toLowerCase()) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `srv-${hash.toString(16).padStart(8, '0')}`;
}

export type AddResult =
  | { ok: true; servers: SavedServer[]; added: SavedServer }
  | { ok: false; reason: 'invalid' | 'duplicate' | 'full' };

/** Adds a server to the list: validated, no duplicates (case-insensitive), at most 10. */
export function addServer(list: readonly SavedServer[], address: string): AddResult {
  const parsed = serverAddressSchema.safeParse(address);
  if (!parsed.success || apiUrlFor(parsed.data) === null) return { ok: false, reason: 'invalid' };
  const id = serverIdFor(parsed.data);
  if (list.some((s) => s.id === id)) return { ok: false, reason: 'duplicate' };
  if (list.length >= MAX_SAVED_SERVERS) return { ok: false, reason: 'full' };
  const added = { id, address: parsed.data };
  return { ok: true, servers: [...list, added], added };
}

/** Reads the saved list from untrusted stored text: anything invalid is dropped. */
export function parseSavedServers(raw: string | null): SavedServer[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  let list: SavedServer[] = [];
  for (const item of value) {
    const address = (item as { address?: unknown } | null)?.address;
    if (typeof address !== 'string') continue;
    const added = addServer(list, address);
    if (added.ok) list = added.servers;
  }
  return list;
}

export type HealthState = 'checking' | 'online' | 'offline';

/** True only for a 200 answer of GET /health with status "ok". Never throws. */
export async function checkHealth(
  apiUrl: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs = 4000,
): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(`${apiUrl}/health`, {
        signal: controller.signal,
      });
      if (!response.ok) return false;
      const body = (await response.json()) as { status?: unknown };
      return body.status === 'ok';
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}
