import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  environmentIdSchema,
  environmentSelectionSchema,
  type EnvironmentSelection,
} from '@hostbridge/shared';

/** File name inside the app's data folder. Holds only environment ids. */
export const ENVIRONMENT_FILE_NAME = 'environment-selection.json';

/** Each id is checked on its own; an unknown or invalid one is dropped (the default applies). */
function parseSaved(text: string): Partial<EnvironmentSelection> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return {};
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return {};
  const record = data as Record<string, unknown>;
  const api = environmentIdSchema.safeParse(record['apiId']);
  const livekit = environmentIdSchema.safeParse(record['livekitId']);
  return {
    ...(api.success ? { apiId: api.data } : {}),
    ...(livekit.success ? { livekitId: livekit.data } : {}),
  };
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

/** Writes to a temporary file, then renames it over the real one. */
export async function saveEnvironmentSelection(
  file: string,
  selection: EnvironmentSelection,
): Promise<void> {
  const valid = environmentSelectionSchema.parse(selection);
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify(valid), 'utf8');
  await rename(temp, file);
}
