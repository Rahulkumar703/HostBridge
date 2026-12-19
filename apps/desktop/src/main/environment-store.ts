import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { serverAddressSchema, type SavedServer } from '@hostbridge/shared';
import { MAX_SERVERS, serverIdFor } from './environments';

/** File name inside the app's data folder. Holds the saved server addresses and the selected id. */
export const ENVIRONMENT_FILE_NAME = 'environment-selection.json';

/** What the file holds, after migration of older files (ADR-0021). */
export interface EnvironmentStore {
  servers: SavedServer[];
  /** "builtin" or the id of a saved server. */
  selectedId: string;
}

const BUILTIN = 'builtin';
const EMPTY: EnvironmentStore = { servers: [], selectedId: BUILTIN };

function parseRecord(text: string): Record<string, unknown> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return {};
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return {};
  return data as Record<string, unknown>;
}

/** Adds an address if it is valid, new (case-insensitive) and the list has room. */
export function withServer(servers: readonly SavedServer[], address: unknown): SavedServer[] {
  const parsed = serverAddressSchema.safeParse(address);
  if (!parsed.success || servers.length >= MAX_SERVERS) return [...servers];
  const id = serverIdFor(parsed.data);
  if (servers.some((s) => s.id === id)) return [...servers];
  return [...servers, { id, address: parsed.data }];
}

/**
 * Reads the file. Never throws. Older files migrate on read: the old own address (customAddress)
 * becomes a saved server and is selected, because it used to replace the list; the old per-part
 * environment ids (apiId, livekitId) collapse to the built-in server.
 */
function parseStore(text: string): EnvironmentStore {
  const record = parseRecord(text);
  let servers: SavedServer[] = [];
  if (Array.isArray(record['servers'])) {
    for (const item of record['servers']) {
      const address =
        typeof item === 'object' && item !== null ? (item as { address?: unknown }).address : item;
      servers = withServer(servers, address);
    }
  }
  const legacy = serverAddressSchema.safeParse(record['customAddress']);
  let selectedId = typeof record['selectedId'] === 'string' ? record['selectedId'] : BUILTIN;
  if (legacy.success) {
    servers = withServer(servers, legacy.data);
    if (record['selectedId'] === undefined) selectedId = serverIdFor(legacy.data);
  }
  if (!servers.some((s) => s.id === selectedId)) selectedId = BUILTIN;
  return { servers, selectedId };
}

export async function loadEnvironmentStore(file: string): Promise<EnvironmentStore> {
  try {
    return parseStore(await readFile(file, 'utf8'));
  } catch {
    return { ...EMPTY, servers: [] };
  }
}

/** Same, but synchronous: the configuration is needed once at startup, before anything else. */
export function loadEnvironmentStoreSync(file: string): EnvironmentStore {
  try {
    return parseStore(readFileSync(file, 'utf8'));
  } catch {
    return { ...EMPTY, servers: [] };
  }
}

/** Writes to a temporary file, then renames it over the real one. Old fields are dropped. */
export async function saveEnvironmentStore(file: string, store: EnvironmentStore): Promise<void> {
  let current: Record<string, unknown> = {};
  try {
    current = parseRecord(await readFile(file, 'utf8'));
  } catch {
    current = {};
  }
  const next: Record<string, unknown> = { ...current };
  for (const old of ['customAddress', 'apiId', 'livekitId']) delete next[old];
  next['servers'] = store.servers.map((s) => ({ id: s.id, address: s.address }));
  next['selectedId'] = store.selectedId;
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify(next), 'utf8');
  await rename(temp, file);
}
