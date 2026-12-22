import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SafeStorageLike } from '../secure-store';
import { createKeyManager, monthOf } from './key-store';

/** A reversible "encryption" that makes the plain text unreadable in the file. */
function fakeSafe(available = true): SafeStorageLike {
  return {
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async (s) =>
      Buffer.from(Buffer.from(s).toString('base64').split('').reverse().join('')),
    decryptStringAsync: async (b) => ({
      result: Buffer.from(b.toString().split('').reverse().join(''), 'base64').toString(),
      shouldReEncrypt: false,
    }),
  };
}

const KEY_A = 'a'.repeat(32);
const KEY_B = 'b'.repeat(32);
const KEY_C = 'c'.repeat(32);

let dir: string;
let file: string;
let time: number;
let n: number;
const make = (safe = fakeSafe()) =>
  createKeyManager(
    file,
    safe,
    () => time,
    () => `id-${String(++n).padStart(8, '0')}`,
  );

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hb-keys-'));
  file = join(dir, 'subtitle-keys.bin');
  time = Date.UTC(2026, 11, 6, 12, 0, 0);
  n = 0;
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('key store', () => {
  it('keeps keys encrypted on disk and shows only label and last 4 characters', async () => {
    const m = make();
    await m.add('Account 1', KEY_A);
    const raw = await readFile(file);
    expect(raw.toString()).not.toContain(KEY_A);
    expect(raw.toString('utf8')).not.toContain('Account 1');
    const state = await m.state();
    expect(JSON.stringify(state)).not.toContain(KEY_A);
    expect(state.keys[0]).toMatchObject({ label: 'Account 1', tail: 'aaaa', state: 'ready' });
    // a second manager (next launch) reads the same keys back
    expect((await make().state()).keys).toHaveLength(1);
  });

  it('saves nothing and refuses when encryption is not available', async () => {
    const m = make(fakeSafe(false));
    await expect(m.add('x', KEY_A)).rejects.toThrow();
    await expect(readFile(file)).rejects.toThrow();
    expect((await m.state()).encryptionAvailable).toBe(false);
  });

  it('rejects duplicates, bad keys and bad labels', async () => {
    const m = make();
    await m.add('One', KEY_A);
    await expect(m.add('Two', KEY_A)).rejects.toThrow('already');
    await expect(m.add('Bad', 'short')).rejects.toThrow();
    await expect(m.add('  ', KEY_B)).rejects.toThrow();
    await expect(m.add('Bad', 'has spaces in it and is long enough')).rejects.toThrow();
  });

  it('renames, removes and reorders', async () => {
    const m = make();
    await m.add('A', KEY_A);
    await m.add('B', KEY_B);
    await m.add('C', KEY_C);
    const ids = (await m.state()).keys.map((k) => k.id);
    await m.move(ids[2] as string, 'up');
    await m.move(ids[0] as string, 'up'); // already first: no change
    expect((await m.state()).keys.map((k) => k.label)).toEqual(['A', 'C', 'B']);
    await m.rename(ids[0] as string, 'First');
    await m.remove(ids[1] as string);
    expect((await m.state()).keys.map((k) => k.label)).toEqual(['First', 'C']);
    await expect(m.remove('nope-nope')).rejects.toThrow();
  });

  it('uses the first usable key and moves on when one is exhausted or refused', async () => {
    const m = make();
    await m.add('A', KEY_A);
    await m.add('B', KEY_B);
    await m.add('C', KEY_C);
    const [a, b] = (await m.state()).keys;
    expect((await m.acquire())?.secret).toBe(KEY_A);
    await m.report(a?.id as string, 'exhausted');
    expect((await m.acquire())?.secret).toBe(KEY_B);
    await m.report(b?.id as string, 'invalid');
    expect((await m.acquire())?.secret).toBe(KEY_C);
    const states = (await m.state()).keys.map((k) => k.state);
    expect(states).toEqual(['exhausted', 'invalid', 'ready']);
  });

  it('rotates per session start, skips unusable keys and keeps order when off', async () => {
    const m = make();
    await m.add('A', KEY_A);
    await m.add('B', KEY_B);
    await m.add('C', KEY_C);
    const [, b] = (await m.state()).keys;
    const pick = async () => (await m.acquire())?.secret;
    expect([await pick(), await pick(), await pick(), await pick()]).toEqual([
      KEY_A,
      KEY_B,
      KEY_C,
      KEY_A,
    ]);
    await m.report(b?.id as string, 'invalid');
    expect([await pick(), await pick()]).toEqual([KEY_C, KEY_A]);
    m.setRotation(false);
    expect([await pick(), await pick()]).toEqual([KEY_A, KEY_A]);
  });

  it('keeps the rotation place when the last used key is removed', async () => {
    const m = make();
    await m.add('A', KEY_A);
    await m.add('B', KEY_B);
    await m.add('C', KEY_C);
    const [, b] = (await m.state()).keys;
    await m.acquire();
    await m.acquire(); // B used last
    await m.remove(b?.id as string);
    expect((await m.acquire())?.secret).toBe(KEY_C);
  });

  it('puts a rate-limited key on a one-minute cooldown, then reuses it', async () => {
    const m = make();
    await m.add('A', KEY_A);
    const id = (await m.state()).keys[0]?.id as string;
    await m.report(id, 'rate');
    expect((await m.state()).keys[0]?.state).toBe('cooldown');
    expect(await m.acquire()).toBeNull();
    expect(await m.hasUsable()).toBe(true); // it will be usable shortly: not "used up"
    time += 66_000;
    expect((await m.acquire())?.secret).toBe(KEY_A);
  });

  it('reports none usable when all are exhausted, and recheck clears the marks', async () => {
    const m = make();
    await m.add('A', KEY_A);
    const id = (await m.state()).keys[0]?.id as string;
    await m.report(id, 'exhausted');
    expect(await m.hasUsable()).toBe(false);
    expect(await m.acquire()).toBeNull();
    await m.recheck();
    expect(await m.hasUsable()).toBe(true);
  });

  it('ignores token and other failures (no verdict on the key)', async () => {
    const m = make();
    await m.add('A', KEY_A);
    const id = (await m.state()).keys[0]?.id as string;
    await m.report(id, 'other');
    await m.report(id, 'token');
    expect((await m.state()).keys[0]?.state).toBe('ready');
  });

  it('counts usage per month on this PC and resets in a new month', async () => {
    const m = make();
    await m.add('A', KEY_A);
    const id = (await m.state()).keys[0]?.id as string;
    await m.addUsage(id, 1800, 3600);
    await m.addUsage(id, 60, 60);
    const first = (await m.state()).keys[0]?.usage;
    expect(first).toMatchObject({ month: monthOf(time), audioSeconds: 1860, billedSeconds: 3660 });
    expect(first?.estimatedUsd).toBeCloseTo(0.46, 2);
    time = Date.UTC(2027, 0, 2);
    expect((await m.state()).keys[0]?.usage).toMatchObject({
      month: '2027-01',
      audioSeconds: 0,
      billedSeconds: 0,
    });
  });

  it('persists usage on flush and starts empty if the file is damaged', async () => {
    const m = make();
    await m.add('A', KEY_A);
    const id = (await m.state()).keys[0]?.id as string;
    await m.addUsage(id, 10, 12);
    await m.flush();
    expect((await make().state()).keys[0]?.usage.billedSeconds).toBe(12);
    const { writeFile } = await import('node:fs/promises');
    await writeFile(file, 'garbage');
    expect((await make().state()).keys).toEqual([]);
  });
});
