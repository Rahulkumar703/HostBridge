import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { SafeStorageLike } from '../secure-store';

/**
 * One value kept in one file, encrypted with Electron safeStorage (async API). Used for the answer
 * settings and for the four context fields (ADR-0019). Without OS encryption nothing is written;
 * a missing, damaged or foreign file reads as the fallback. The content is never logged.
 */
/** The part of a Zod schema the store uses (apps/desktop does not depend on zod itself). */
export interface StoreSchema<T> {
  parse(value: unknown): T;
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

export interface EncryptedStore<T> {
  load(): Promise<T>;
  save(value: T): Promise<void>;
}

export function createEncryptedStore<T>(
  file: string,
  safe: SafeStorageLike,
  schema: StoreSchema<T>,
  fallback: T,
): EncryptedStore<T> {
  return {
    async load() {
      try {
        if (!(await safe.isAsyncEncryptionAvailable())) return fallback;
        const { result } = await safe.decryptStringAsync(await readFile(file));
        const parsed = schema.safeParse(JSON.parse(result));
        return parsed.success ? parsed.data : fallback;
      } catch {
        return fallback;
      }
    },
    async save(value) {
      const valid = schema.parse(value);
      if (!(await safe.isAsyncEncryptionAvailable()))
        throw new Error('Encryption is not available');
      const encrypted = await safe.encryptStringAsync(JSON.stringify(valid));
      await mkdir(dirname(file), { recursive: true });
      const temp = `${file}.tmp`;
      await writeFile(temp, encrypted);
      await rename(temp, file);
    },
  };
}
