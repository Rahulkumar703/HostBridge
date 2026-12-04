import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { opacityPayloadSchema } from '@hostbridge/shared';

/** What the IPC layer needs from the window settings file. */
export interface WindowSettingsSink {
  /** Remembers the opacity. Many calls in a row (a slider drag) become one write. */
  saveOpacity(opacity: number): void;
}

/** The saved opacity, or 1 (solid) if there is none or it is not valid. Never throws. */
export async function loadOpacity(file: string): Promise<number> {
  try {
    const data = JSON.parse(await readFile(file, 'utf8')) as { opacity?: unknown };
    const parsed = opacityPayloadSchema.safeParse(data.opacity);
    return parsed.success ? parsed.data : 1;
  } catch {
    return 1;
  }
}

/** Writes to a temporary file, then renames it over the real one. */
export async function saveOpacity(file: string, opacity: number): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify({ opacity }), 'utf8');
  await rename(temp, file);
}

/** Debounced writer: only the last value of a quick series is written. */
export function createWindowSettingsSink(file: string, delayMs = 400): WindowSettingsSink {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    saveOpacity(opacity) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void saveOpacity(file, opacity).catch(() => undefined); // best effort; next launch is solid
      }, delayMs);
    },
  };
}
