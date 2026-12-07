import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SafeStorageLike } from '../secure-store';
import { createAnswerKeyManager } from './keys';

const safe: SafeStorageLike = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (s) => Buffer.from(s),
  decryptStringAsync: async (b) => ({ result: b.toString(), shouldReEncrypt: false }),
};
const KEY = 'AIza-key-aaaaaaaaaaaaaaaa';
let dir = '';
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('invalid key handling', () => {
  it('clears an invalid mark when the same key is added again or switched on again', async () => {
    dir = await mkdtemp(join(tmpdir(), 'hb-keys-revive-'));
    let n = 0;
    const m = createAnswerKeyManager(
      join(dir, 'k.bin'),
      safe,
      Date.now,
      () => `id-${String(++n).padStart(8, '0')}`,
    );
    await m.add('One', KEY);
    const [first] = await m.views();
    if (!first) throw new Error('missing');
    await m.report(first.id, { kind: 'invalid' });
    expect((await m.views())[0]?.state).toBe('invalid');
    await m.add('Renamed', KEY);
    expect(await m.views()).toMatchObject([{ id: first.id, label: 'Renamed', state: 'ready' }]);
    await m.report(first.id, { kind: 'invalid' });
    await m.setEnabled(first.id, true);
    expect((await m.views())[0]?.state).toBe('ready');
    await expect(m.add('Again', KEY)).rejects.toThrow(/already saved/);
  });
});
