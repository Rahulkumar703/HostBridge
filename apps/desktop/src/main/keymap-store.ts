import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  DEFAULT_KEYMAP,
  isValidAccelerator,
  KEYMAP_ACTIONS,
  normalizeAccelerator,
  type Keymap,
} from '@hostbridge/shared';

/** Defaults overlaid with any valid, non-conflicting entries from `raw`. Never throws. */
export function mergeKeymap(raw: unknown): Keymap {
  const merged: Keymap = { ...DEFAULT_KEYMAP };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return merged;
  const data = raw as Record<string, unknown>;
  const used = new Set<string>();
  for (const action of KEYMAP_ACTIONS) {
    const value = data[action];
    if (typeof value === 'string' && isValidAccelerator(value)) {
      const normalized = normalizeAccelerator(value);
      if (!used.has(normalized)) {
        merged[action] = normalized;
        used.add(normalized);
        continue;
      }
    }
    used.add(merged[action]);
  }
  return merged;
}

/** Reads the key map file. Missing or damaged file means the defaults. */
export async function loadKeymap(file: string): Promise<Keymap> {
  try {
    return mergeKeymap(JSON.parse(await readFile(file, 'utf8')) as unknown);
  } catch {
    return { ...DEFAULT_KEYMAP };
  }
}

/** Writes to a temporary file, then renames it over the real one. */
export async function saveKeymap(file: string, keymap: Keymap): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify(keymap, null, 2), 'utf8');
  await rename(temp, file);
}
