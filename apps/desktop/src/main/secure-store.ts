import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** The part of Electron's safeStorage that the store uses (so tests can fake it). */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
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
  return {
    async save(token) {
      if (!safe.isEncryptionAvailable()) return false;
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, safe.encryptString(token));
      return true;
    },
    async load() {
      if (!safe.isEncryptionAvailable()) return null;
      try {
        return safe.decryptString(await readFile(file));
      } catch {
        return null; // missing, damaged, or from another Windows user
      }
    },
    async clear() {
      await rm(file, { force: true });
    },
  };
}
