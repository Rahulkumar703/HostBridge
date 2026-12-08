import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SafeStorageLike } from '../secure-store';
import { createAnswerKeyManager, EXHAUSTED_RECHECK_MS, DEFAULT_COOLDOWN_MS } from './keys';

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

const A = 'AIza-key-aaaaaaaaaaaaaaaa';
const B = 'AIza-key-bbbbbbbbbbbbbbbb';
const C = 'AIza-key-cccccccccccccccc';

let dir: string;
let file: string;
let time: number;
let n: number;
const make = (safe = fakeSafe()) =>
  createAnswerKeyManager(
    file,
    safe,
    () => time,
    () => `id-${String(++n).padStart(8, '0')}`,
  );

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hb-answer-keys-'));
  file = join(dir, 'answer-keys-gemini.bin');
  time = Date.UTC(2026, 11, 6, 12, 0, 0);
  n = 0;
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('answer key manager', () => {
  it('shows the provider-reported daily quota until its reset time passes', async () => {
    const m = make();
    await m.add('One', A);
    const id = (await m.views())[0]?.id ?? '';
    await m.recordUse(id, { limit: 1000, remaining: 970, resetMs: 60_000 });
    expect((await m.views())[0]?.quota).toEqual({
      limit: 1000,
      remaining: 970,
      resetsAt: time + 60_000,
    });
    time += 61_000;
    expect((await m.views())[0]?.quota).toBeUndefined();
  });

  it('counts requests per key for today and this month, and rolls over', async () => {
    const m = make();
    await m.add('One', A);
    const id = (await m.views())[0]?.id ?? '';
    expect((await m.views())[0]?.usage).toEqual({ today: 0, month: 0 });
    await m.recordUse(id);
    await m.recordUse(id);
    expect((await m.views())[0]?.usage).toEqual({ today: 2, month: 2 });
    time += 2 * 86_400_000; // two days later, same month
    expect((await m.views())[0]?.usage).toEqual({ today: 0, month: 2 });
    await m.recordUse(id);
    expect((await m.views())[0]?.usage).toEqual({ today: 1, month: 3 });
    time += 40 * 86_400_000; // next month
    expect((await m.views())[0]?.usage).toEqual({ today: 0, month: 0 });
  });

  it('stores keys encrypted and shows only label, last 4 and state', async () => {
    const m = make();
    await m.add('One', A);
    expect((await readFile(file)).toString()).not.toContain(A);
    const [view] = await m.views();
    expect(view).toMatchObject({ label: 'One', last4: A.slice(-4), enabled: true, state: 'ready' });
    expect(JSON.stringify(view)).not.toContain(A);
    expect(await make().views()).toHaveLength(1); // survives a restart
  });

  it('refuses to add a key without OS encryption, and keeps nothing', async () => {
    const m = make(fakeSafe(false));
    await expect(m.add('One', A)).rejects.toThrow();
    expect(await m.views()).toEqual([]);
  });

  it('rejects duplicates and bad key text', async () => {
    const m = make();
    await m.add('One', A);
    await expect(m.add('Two', A)).rejects.toThrow('already saved');
    await expect(m.add('Bad', 'has space in it')).rejects.toThrow();
  });

  it('uses the first enabled, ready key in order and skips tried ones', async () => {
    const m = make();
    await m.add('One', A);
    await m.add('Two', B);
    await m.add('Three', C);
    const [one, two] = await m.views();
    expect((await m.acquire())?.label).toBe('One');
    expect((await m.acquire(new Set([one?.id ?? ''])))?.label).toBe('Two');
    await m.setEnabled(two?.id ?? '', false);
    expect((await m.acquire(new Set([one?.id ?? ''])))?.label).toBe('Three');
    await m.move(one?.id ?? '', 'down'); // order: Two, One, Three; Two is disabled
    expect((await m.acquire())?.label).toBe('One');
  });

  it('puts a rate-limited key in cooldown for Retry-After, or 60 s, then frees it', async () => {
    const m = make();
    await m.add('One', A);
    await m.add('Two', B);
    const [one, two] = await m.views();
    await m.report(one?.id ?? '', { kind: 'cooldown', ms: 30_000 });
    await m.report(two?.id ?? '', { kind: 'cooldown' });
    expect(await m.acquire()).toBeNull();
    expect(await m.nextAvailableAt()).toBe(time + 30_000);
    time += 30_000;
    expect((await m.acquire())?.label).toBe('One');
    time += DEFAULT_COOLDOWN_MS - 30_000;
    expect((await m.acquire(new Set([one?.id ?? ''])))?.label).toBe('Two');
  });

  it('marks a used-up quota exhausted until the reset time, or 1 hour', async () => {
    const m = make();
    await m.add('One', A);
    await m.add('Two', B);
    const [one, two] = await m.views();
    await m.report(one?.id ?? '', { kind: 'exhausted', resetInMs: 5 * 60_000 });
    await m.report(two?.id ?? '', { kind: 'exhausted' });
    const views = await m.views();
    expect(views[0]).toMatchObject({ state: 'exhausted', resetsAt: time + 5 * 60_000 });
    expect(views[1]).toMatchObject({ state: 'exhausted', resetsAt: time + EXHAUSTED_RECHECK_MS });
    time += 5 * 60_000;
    expect((await m.acquire())?.label).toBe('One');
  });

  it('keeps a rejected key invalid until a recheck', async () => {
    const m = make();
    await m.add('One', A);
    const [one] = await m.views();
    await m.report(one?.id ?? '', { kind: 'invalid' });
    time += 10 * EXHAUSTED_RECHECK_MS;
    expect(await m.acquire()).toBeNull();
    expect((await m.views())[0]?.state).toBe('invalid');
    expect(await m.nextAvailableAt()).toBeNull();
    await m.recheck();
    expect((await m.acquire())?.label).toBe('One');
  });

  it('renames and removes keys', async () => {
    const m = make();
    await m.add('One', A);
    const [one] = await m.views();
    await m.rename(one?.id ?? '', 'Renamed');
    expect((await m.views())[0]?.label).toBe('Renamed');
    await m.remove(one?.id ?? '');
    expect(await m.views()).toEqual([]);
    await expect(m.remove('id-99999999')).rejects.toThrow('Unknown key');
  });
});
