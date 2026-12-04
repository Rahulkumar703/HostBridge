import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { refreshTokenPayloadSchema } from '@hostbridge/shared';

/** The part of Electron's safeStorage that the store uses (so tests can fake it). */
export interface SafeStorageLike {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plain: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

export interface SecureStore {
  /** Stores the token encrypted. Returns false if encryption is not available (nothing saved). */
  save(token: string): Promise<boolean>;
  /** The stored token, or null if there is none or it cannot be read. */
  load(): Promise<string | null>;
  clear(): Promise<void>;
}

/**
 * Keeps one secret (the refresh token) in a file, encrypted with the operating system's
 * protection for the current Windows user. Without encryption nothing is written: a token in
 * plain text on disk is never an option (the person simply signs in again next time).
 */
export function createSecureStore(file: string, safe: SafeStorageLike): SecureStore {
  const store: SecureStore = {
    async save(token) {
      if (!(await safe.isAsyncEncryptionAvailable())) return false;
      const encrypted = await safe.encryptStringAsync(token);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, encrypted);
      return true;
    },
    async load() {
      if (!(await safe.isAsyncEncryptionAvailable())) return null;
      try {
        const { result, shouldReEncrypt } = await safe.decryptStringAsync(await readFile(file));
        // An empty or damaged value is "no token", never an error for the caller.
        const token = refreshTokenPayloadSchema.safeParse(result);
        if (!token.success) return null;
        // The OS key was rotated: save the token again under the new key (best effort).
        if (shouldReEncrypt) void store.save(token.data).catch(() => undefined);
        return token.data;
      } catch {
        return null; // missing, damaged, or from another Windows user
      }
    },
    async clear() {
      await rm(file, { force: true });
    },
  };
  return store;
}
