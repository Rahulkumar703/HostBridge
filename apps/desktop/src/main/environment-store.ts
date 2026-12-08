import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  environmentIdSchema,
  environmentSelectionSchema,
  serverAddressSchema,
  type EnvironmentSelection,
} from '@hostbridge/shared';

/** File name inside the app's data folder. Holds only environment ids and one typed server address. */
export const ENVIRONMENT_FILE_NAME = 'environment-selection.json';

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

/** Each id is checked on its own; an unknown or invalid one is dropped (the default applies). */
function parseSaved(text: string): Partial<EnvironmentSelection> {
  const record = parseRecord(text);
  const api = environmentIdSchema.safeParse(record['apiId']);
  const livekit = environmentIdSchema.safeParse(record['livekitId']);
  return {
    ...(api.success ? { apiId: api.data } : {}),
    ...(livekit.success ? { livekitId: livekit.data } : {}),
  };
}

function parseAddress(text: string): string | null {
  const address = serverAddressSchema.safeParse(parseRecord(text)['customAddress']);
  return address.success ? address.data : null;
}

/** The saved choice. Never throws; a missing or damaged file gives {}. */
export async function loadEnvironmentSelection(
  file: string,
): Promise<Partial<EnvironmentSelection>> {
  try {
    return parseSaved(await readFile(file, 'utf8'));
  } catch {
    return {};
  }
}

/** Same, but synchronous: the configuration is needed once at startup, before anything else. */
export function loadEnvironmentSelectionSync(file: string): Partial<EnvironmentSelection> {
  try {
    return parseSaved(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

/** The address the user typed, or null. Never throws. */
export async function loadCustomAddress(file: string): Promise<string | null> {
  try {
    return parseAddress(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

export function loadCustomAddressSync(file: string): string | null {
  try {
    return parseAddress(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Writes to a temporary file, then renames it over the real one. Keeps the other saved fields. */
async function writeMerged(file: string, patch: Record<string, unknown>): Promise<void> {
  let current: Record<string, unknown> = {};
  try {
    current = parseRecord(await readFile(file, 'utf8'));
  } catch {
    current = {};
  }
  const next: Record<string, unknown> = { ...current, ...patch };
  for (const key of Object.keys(next)) if (next[key] === null) delete next[key];
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify(next), 'utf8');
  await rename(temp, file);
}

export async function saveEnvironmentSelection(
  file: string,
  selection: EnvironmentSelection,
): Promise<void> {
  await writeMerged(file, { ...environmentSelectionSchema.parse(selection) });
}

/** Saves the typed address, or removes it (null). */
export async function saveCustomAddress(file: string, address: string | null): Promise<void> {
  await writeMerged(file, {
    customAddress: address === null ? null : serverAddressSchema.parse(address),
  });
}
