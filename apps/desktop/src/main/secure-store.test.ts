import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSecureStore, type SafeStorageLike } from './secure-store';

/** A fake "encryption" that is easy to recognise: reversed bytes. Not real protection. */
const fakeSafe = (available = true): SafeStorageLike => ({
  isAsyncEncryptionAvailable: () => Promise.resolve(available),
  encryptStringAsync: (plain) => Promise.resolve(Buffer.from([...Buffer.from(plain)].reverse())),
  decryptStringAsync: (encrypted) =>
    Promise.resolve({
      result: Buffer.from([...encrypted].reverse()).toString('utf8'),
      shouldReEncrypt: false,
    }),
});

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hb-store-'));
  file = join(dir, 'nested', 'token.bin');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('secure store', () => {
  it('saves, loads and clears the token', async () => {
    const store = createSecureStore(file, fakeSafe());
    expect(await store.load()).toBeNull();
    expect(await store.save('a-refresh-token-value-123456')).toBe(true);
    expect(await store.load()).toBe('a-refresh-token-value-123456');
    await store.clear();
    expect(await store.load()).toBeNull();
    await expect(store.clear()).resolves.toBeUndefined();
  });

  it('never writes the token as plain text', async () => {
    const store = createSecureStore(file, fakeSafe());
    await store.save('a-refresh-token-value-123456');
    expect((await readFile(file)).toString('utf8')).not.toContain('a-refresh-token-value-123456');
  });

  it('writes nothing when encryption is not available', async () => {
    const store = createSecureStore(file, fakeSafe(false));
    expect(await store.save('a-refresh-token-value-123456')).toBe(false);
    await expect(readFile(file)).rejects.toThrow();
    expect(await store.load()).toBeNull();
  });

  it('treats an empty or too short decrypted value as no token, not an error', async () => {
    for (const value of ['', 'short']) {
      const odd: SafeStorageLike = {
        ...fakeSafe(),
        decryptStringAsync: () => Promise.resolve({ result: value, shouldReEncrypt: false }),
      };
      await createSecureStore(file, fakeSafe()).save('a-refresh-token-value-123456');
      await expect(createSecureStore(file, odd).load()).resolves.toBeNull();
    }
  });

  it('saves the token again when the system key was rotated', async () => {
    const token = 'a-refresh-token-value-123456';
    const encrypt = vi.fn(fakeSafe().encryptStringAsync);
    const rotated: SafeStorageLike = {
      ...fakeSafe(),
      encryptStringAsync: encrypt,
      decryptStringAsync: () => Promise.resolve({ result: token, shouldReEncrypt: true }),
    };
    await createSecureStore(file, fakeSafe()).save(token);
    expect(await createSecureStore(file, rotated).load()).toBe(token);
    await vi.waitFor(() => expect(encrypt).toHaveBeenCalledWith(token));
  });

  it('treats a damaged file as no token', async () => {
    const throwing: SafeStorageLike = {
      ...fakeSafe(),
      decryptStringAsync: () => Promise.reject(new Error('bad data')),
    };
    await createSecureStore(file, fakeSafe()).save('a-refresh-token-value-123456');
    expect(await createSecureStore(file, throwing).load()).toBeNull();
  });
});
