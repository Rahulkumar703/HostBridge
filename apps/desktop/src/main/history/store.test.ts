import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HISTORY_LIMITS, type HistoryEntry } from '@hostbridge/shared';
import type { SafeStorageLike } from '../secure-store';
import { formatHistory } from './format';
import { createHistoryStore, historyFileName, type HistoryStore } from './store';

const CODE = 'ABCDEFGHJK';
const OTHER = 'KJHGFEDCBA';

/** Reversible fake: "enc:" + text. */
function fakeSafe(available = true): SafeStorageLike {
  return {
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async (p) => Buffer.from(`enc:${p}`),
    decryptStringAsync: async (b) => {
      const s = b.toString();
      if (!s.startsWith('enc:')) throw new Error('bad');
      return { result: s.slice(4), shouldReEncrypt: false };
    },
  };
}

let dir: string;
let clock = 1_000_000_000_000;
let store: HistoryStore;
const logs: string[] = [];

const entry = (n: number, text = `line ${String(n)}`): HistoryEntry => ({
  t: clock - 1000 + n,
  kind: 'line',
  who: 'Ann',
  src: 'mic',
  text,
});

function make(available = true): HistoryStore {
  return createHistoryStore({
    dir,
    safe: fakeSafe(available),
    now: () => clock,
    log: (m, f) => void logs.push(`${m} ${JSON.stringify(f ?? {})}`),
  });
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hb-history-'));
  clock = Date.now();
  logs.length = 0;
  store = make();
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('history store', () => {
  it('appends and reads back in order, with no readable text in the file name', async () => {
    await store.append('acc', CODE, 's1', [entry(1), entry(2)]);
    await store.append('acc', CODE, 's1', [entry(3)]);
    expect((await store.read('acc', CODE)).map((e) => e.text)).toEqual([
      'line 1',
      'line 2',
      'line 3',
    ]);
    const files = await readdir(dir);
    expect(files).toEqual([historyFileName('acc', CODE)]);
    expect(files[0]).not.toContain(CODE);
    expect((await store.summary('acc', CODE)).count).toBe(3);
  });

  it('keeps accounts and rooms apart', async () => {
    await store.append('acc', CODE, 's', [entry(1)]);
    expect(await store.read('other', CODE)).toEqual([]);
    expect(await store.read('acc', OTHER)).toEqual([]);
  });

  it('writes nothing when encryption is unavailable', async () => {
    const off = make(false);
    expect(await off.append('acc', CODE, 's', [entry(1)])).toBe(false);
    expect(await readdir(dir)).toEqual([]);
  });

  it('survives a damaged line and deletes a file nothing can read', async () => {
    await store.append('acc', CODE, 's', [entry(1)]);
    const file = join(dir, historyFileName('acc', CODE));
    const good = await readFile(file, 'utf8');
    await writeFile(file, `${good}@@@not-base64-json\n${good}`);
    expect(await store.read('acc', CODE)).toHaveLength(2);
    await writeFile(file, 'garbage\nmore garbage\n');
    const fresh = make();
    expect(await fresh.read('acc', CODE)).toEqual([]);
    expect(await readdir(dir)).toEqual([]);
  });

  it('rewrites without the oldest entries when over the entry cap', async () => {
    const batch = (from: number) =>
      Array.from({ length: 50 }, (_, i) => entry(from + i, `n${String(from + i)}`));
    for (let i = 0; i < 41; i++) await store.append('acc', CODE, 's', batch(i * 50)); // 2050
    const all = await store.read('acc', CODE);
    expect(all).toHaveLength(HISTORY_LIMITS.maxEntriesPerRoom);
    expect(all[0]?.text).toBe('n50');
    expect(all.at(-1)?.text).toBe('n2049');
    expect(logs.some((l) => l.startsWith('history.room.rewritten'))).toBe(true);
  });

  it('rewrites when over the byte cap', async () => {
    const big = (n: number) => entry(n, 'x'.repeat(4000));
    for (let i = 0; i < 70; i++) {
      await store.append(
        'acc',
        CODE,
        's',
        Array.from({ length: 5 }, (_, j) => big(i * 5 + j)),
      );
    }
    const s = await store.summary('acc', CODE);
    expect(s.bytes).toBeLessThanOrEqual(HISTORY_LIMITS.maxBytesPerRoom);
    expect(s.count).toBeLessThan(350);
  });

  it('prunes entries older than 24 hours at start, and old files without reading them', async () => {
    const old: HistoryEntry = { ...entry(1), t: clock - HISTORY_LIMITS.maxAgeMs - 5000 };
    await store.append('acc', CODE, 's', [old, entry(2)]);
    await store.append('acc', OTHER, 's', [entry(3)]);
    const stale = join(dir, historyFileName('acc', OTHER));
    const past = new Date(clock - HISTORY_LIMITS.maxAgeMs - 20 * 60 * 1000);
    await utimes(stale, past, past);
    await make().pruneAge();
    expect((await store.read('acc', CODE)).map((e) => e.text)).toEqual(['line 2']);
    expect(await readdir(dir)).toEqual([historyFileName('acc', CODE)]);
  });

  it("prune deletes only this account's rooms that are not live", async () => {
    await store.append('acc', CODE, 's', [entry(1)]);
    await store.append('acc', OTHER, 's', [entry(2)]);
    await store.append('b', OTHER, 's', [entry(3)]);
    await store.prune('acc', [CODE]);
    expect(await store.read('acc', CODE)).toHaveLength(1);
    expect(await store.read('acc', OTHER)).toEqual([]);
    expect(await store.read('b', OTHER)).toHaveLength(1);
  });

  it('removes one room, one account, or everything', async () => {
    await store.append('acc', CODE, 's', [entry(1)]);
    await store.append('acc', OTHER, 's', [entry(2)]);
    await store.append('b', CODE, 's', [entry(3)]);
    await store.remove('acc', CODE);
    expect(await store.read('acc', CODE)).toEqual([]);
    expect(await store.removeAccount('acc')).toBe(1);
    expect(await store.read('b', CODE)).toHaveLength(1);
    await store.removeAll();
    expect(await readdir(dir)).toEqual([]);
  });

  it('runs concurrent appends of one room in order and logs no text', async () => {
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        store.append('acc', CODE, 's', [entry(i, `SECRET-${String(i)}`)]),
      ),
    );
    expect((await store.read('acc', CODE)).map((e) => e.text)).toEqual(
      Array.from({ length: 20 }, (_, i) => `SECRET-${String(i)}`),
    );
    expect(logs.join('\n')).not.toContain('SECRET');
  });

  it('formats lines and answers as plain text', () => {
    const text = formatHistory(CODE, [
      entry(1, 'hello'),
      { t: clock, kind: 'answer', who: 'AI', src: 'mic', text: 'Yes.', q: 'Is it?', model: 'm1' },
    ]);
    expect(text).toContain(`HostBridge room ${CODE}`);
    expect(text).toContain('Ann: hello');
    expect(text).toContain('Question: Is it?');
    expect(text).toContain('Answer (m1): Yes.');
  });

  it('lists sessions newest first and reads or deletes one session only', async () => {
    const ans = { ...entry(5), kind: 'answer' as const, text: 'ans' };
    await store.append('acc', CODE, 'old', [entry(1), entry(2)]);
    await store.append('acc', CODE, 'new', [entry(10), ans]);
    await store.append('acc', OTHER, 'x', [entry(3)]);
    expect(await store.sessions('acc', CODE)).toEqual([
      { session: 'new', start: entry(5).t, end: entry(10).t, count: 2, answers: 1 },
      { session: 'old', start: entry(1).t, end: entry(2).t, count: 2, answers: 0 },
    ]);
    expect((await store.read('acc', CODE, 'old')).map((e) => e.text)).toEqual(['line 1', 'line 2']);
    expect((await store.read('acc', CODE)).length).toBe(4);
    await store.removeSession('acc', CODE, 'old');
    expect((await store.sessions('acc', CODE)).map((x) => x.session)).toEqual(['new']);
    expect((await store.read('acc', OTHER)).length).toBe(1);
    await store.removeSession('acc', CODE, 'new');
    expect(await readdir(dir)).toEqual([historyFileName('acc', OTHER)]);
  });

  it('leaves out expired entries from sessions', async () => {
    const old = { ...entry(1), t: clock - HISTORY_LIMITS.maxAgeMs - 5000 };
    await store.append('acc', CODE, 'gone', [old]);
    await store.append('acc', CODE, 'kept', [entry(2)]);
    expect((await store.sessions('acc', CODE)).map((x) => x.session)).toEqual(['kept']);
  });
});
