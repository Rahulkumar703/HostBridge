import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { opacityPayloadSchema } from '@hostbridge/shared';

/** What the IPC layer needs from the window settings file. */
export interface WindowSettingsSink {
  /** Remembers the opacity. Many calls in a row (a slider drag) become one write. */
  saveOpacity(opacity: number): void;
  /** Remembers the always-on-top choice (written at once; it changes rarely). */
  saveAlwaysOnTop(on: boolean): void;
}

async function readAll(file: string): Promise<Record<string, unknown>> {
  try {
    const data: unknown = JSON.parse(await readFile(file, 'utf8'));
    return typeof data === 'object' && data !== null && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** The saved opacity, or 1 (solid) if there is none or it is not valid. Never throws. */
export async function loadOpacity(file: string): Promise<number> {
  const parsed = opacityPayloadSchema.safeParse((await readAll(file))['opacity']);
  return parsed.success ? parsed.data : 1;
}

/** The saved always-on-top choice; true (the default) if there is none or it is not valid. */
export async function loadAlwaysOnTop(file: string): Promise<boolean> {
  const value = (await readAll(file))['alwaysOnTop'];
  return typeof value === 'boolean' ? value : true;
}

/** Changes one key, keeping the others. Writes to a temporary file, then renames it over the real one. */
async function saveKey(file: string, key: string, value: unknown): Promise<void> {
  const current = await readAll(file);
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify({ ...current, [key]: value }), 'utf8');
  await rename(temp, file);
}

export const saveOpacity = (file: string, opacity: number): Promise<void> =>
  saveKey(file, 'opacity', opacity);
export const saveAlwaysOnTop = (file: string, on: boolean): Promise<void> =>
  saveKey(file, 'alwaysOnTop', on);

/** Debounced writer for the opacity; all writes run one after another so none loses another's key. */
export function createWindowSettingsSink(file: string, delayMs = 400): WindowSettingsSink {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();
  const queue = (job: () => Promise<void>): void => {
    chain = chain.then(job).catch(() => undefined); // best effort; the defaults apply next launch
  };
  return {
    saveOpacity(opacity) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        queue(() => saveOpacity(file, opacity));
      }, delayMs);
    },
    saveAlwaysOnTop(on) {
      queue(() => saveAlwaysOnTop(file, on));
    },
  };
}
