import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  SUBTITLE_CLOUD_MAX_KEYS,
  SUBTITLE_CLOUD_PRICE_PER_HOUR,
  subtitleKeyFileSchema,
  type SubtitleKeyRecord,
  subtitleCloudStateSchema,
  subtitleKeyAddSchema,
  subtitleKeyLabelSchema,
  type SubtitleCloudState,
} from '@hostbridge/shared';
import type { SafeStorageLike } from '../secure-store';
import type { CloudFailure } from './cloud-errors';

const COOLDOWN_MS = 65_000;
const SAVE_EVERY_MS = 30_000;

type KeyRecord = SubtitleKeyRecord;

/** The first usable entry after `cursor`, wrapping around. */
function pickKey<T>(
  list: readonly T[],
  cursor: number,
  usable: (item: T) => boolean,
): T | undefined {
  for (let n = 1; n <= list.length; n++) {
    const item = list[(cursor + n) % list.length];
    if (item !== undefined && usable(item)) return item;
  }
  return undefined;
}

export const monthOf = (ms: number): string => new Date(ms).toISOString().slice(0, 7);

export interface KeyManager {
  /** Public view of the keys (never a secret). */
  state(): Promise<Omit<SubtitleCloudState, 'engine'>>;
  add(label: string, key: string): Promise<void>;
  rename(id: string, label: string): Promise<void>;
  remove(id: string): Promise<void>;
  move(id: string, direction: 'up' | 'down'): Promise<void>;
  /** Clears exhausted, invalid and cooldown marks. */
  recheck(): Promise<void>;
  /** The next usable key in turn (round-robin per session start), or null. The secret stays in main. */
  acquire(): Promise<{ id: string; secret: string } | null>;
  /** True when at least one key is not exhausted or invalid. */
  hasUsable(): Promise<boolean>;
  report(id: string, failure: CloudFailure): Promise<void>;
  addUsage(id: string, audioSeconds: number, billedSeconds: number): Promise<void>;
  /** Writes pending usage now. */
  flush(): Promise<void>;
  onChange(listener: () => void): () => void;
}

/**
 * The user's AssemblyAI keys, in order, in one file encrypted with Electron safeStorage (like the
 * refresh token). Without OS encryption nothing is written and adding a key fails: a key in plain
 * text on disk is never an option. Labels and usage are inside the same encrypted file.
 */
export function createKeyManager(
  file: string,
  safe: SafeStorageLike,
  now: () => number = Date.now,
  newId: () => string = randomUUID,
): KeyManager {
  let keys: KeyRecord[] | null = null;
  let activeId: string | undefined;
  /** Index of the key picked for the last session start (round-robin); in memory only. */
  let cursor = -1;
  let chain: Promise<unknown> = Promise.resolve();
  let lastSave = 0;
  let dirty = false;
  const listeners = new Set<() => void>();

  const serial = <T>(job: () => Promise<T>): Promise<T> => {
    const run = chain.then(job, job);
    chain = run.catch(() => undefined);
    return run;
  };

  async function load(): Promise<KeyRecord[]> {
    if (keys) return keys;
    let loaded: KeyRecord[] = [];
    try {
      if (await safe.isAsyncEncryptionAvailable()) {
        const { result } = await safe.decryptStringAsync(await readFile(file));
        const parsed = subtitleKeyFileSchema.safeParse(JSON.parse(result));
        if (parsed.success) loaded = parsed.data.keys;
      }
    } catch {
      loaded = []; // missing, damaged or from another Windows user: start empty
    }
    keys = loaded;
    return loaded;
  }

  async function save(): Promise<void> {
    const list = await load();
    if (!(await safe.isAsyncEncryptionAvailable())) throw new Error('Encryption is not available');
    const encrypted = await safe.encryptStringAsync(JSON.stringify({ v: 1, keys: list }));
    await mkdir(dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    await writeFile(temp, encrypted);
    await rename(temp, file);
    lastSave = now();
    dirty = false;
  }

  const changed = (): void => {
    for (const l of listeners) l();
  };

  /** Rolls usage over to the current month and ends finished cooldowns. */
  function refresh(list: KeyRecord[]): void {
    const t = now();
    const month = monthOf(t);
    for (const k of list) {
      if (k.usage.month !== month) k.usage = { month, audioSeconds: 0, billedSeconds: 0 };
      if (k.state === 'cooldown' && (k.cooldownUntil ?? 0) <= t) {
        k.state = 'ready';
        delete k.reason;
        delete k.cooldownUntil;
      }
    }
  }

  const mutate = (fn: (list: KeyRecord[]) => void): Promise<void> =>
    serial(async () => {
      const list = await load();
      const before = structuredClone(list);
      try {
        fn(list);
        await save();
      } catch (error) {
        list.splice(0, list.length, ...before); // a change that was not saved is not kept
        throw error;
      }
      changed();
    });

  return {
    async state() {
      const list = await load();
      refresh(list);
      return subtitleCloudStateSchema.omit({ engine: true }).parse({
        encryptionAvailable: await safe.isAsyncEncryptionAvailable(),
        keys: list.map((k) => ({
          id: k.id,
          label: k.label,
          tail: k.secret.slice(-4),
          state: k.state,
          ...(k.reason ? { reason: k.reason } : {}),
          usage: {
            ...k.usage,
            estimatedUsd:
              Math.round((k.usage.billedSeconds / 3600) * SUBTITLE_CLOUD_PRICE_PER_HOUR * 100) /
              100,
          },
        })),
        ...(activeId && list.some((k) => k.id === activeId) ? { activeKeyId: activeId } : {}),
      });
    },
    add: (label, key) =>
      mutate((list) => {
        const parsed = subtitleKeyAddSchema.parse({ label, key });
        if (list.length >= SUBTITLE_CLOUD_MAX_KEYS) throw new Error('Too many keys');
        if (list.some((k) => k.secret === parsed.key)) throw new Error('That key is already saved');
        list.push({
          id: newId(),
          label: parsed.label,
          secret: parsed.key,
          state: 'ready',
          usage: { month: monthOf(now()), audioSeconds: 0, billedSeconds: 0 },
        });
      }),
    rename: (id, label) =>
      mutate((list) => {
        const k = list.find((x) => x.id === id);
        if (!k) throw new Error('Unknown key');
        k.label = subtitleKeyLabelSchema.parse(label);
      }),
    remove: (id) =>
      mutate((list) => {
        const i = list.findIndex((x) => x.id === id);
        if (i < 0) throw new Error('Unknown key');
        list.splice(i, 1);
        if (i <= cursor) cursor--;
        if (activeId === id) activeId = undefined;
      }),
    move: (id, direction) =>
      mutate((list) => {
        const i = list.findIndex((x) => x.id === id);
        if (i < 0) throw new Error('Unknown key');
        const j = direction === 'up' ? i - 1 : i + 1;
        const a = list[i];
        const b = list[j];
        if (!a || !b) return;
        list[i] = b;
        list[j] = a;
      }),
    recheck: () =>
      mutate((list) => {
        for (const k of list) {
          k.state = 'ready';
          delete k.reason;
          delete k.cooldownUntil;
        }
      }),
    async acquire() {
      const list = await load();
      refresh(list);
      const k = pickKey(list, cursor, (x) => x.state === 'ready');
      if (k) cursor = list.indexOf(k);
      activeId = k?.id;
      changed();
      return k ? { id: k.id, secret: k.secret } : null;
    },
    async hasUsable() {
      const list = await load();
      refresh(list);
      return list.some((k) => k.state === 'ready' || k.state === 'cooldown');
    },
    report: (id, failure) =>
      mutate((list) => {
        const k = list.find((x) => x.id === id);
        if (!k || failure === 'other' || failure === 'token') return;
        if (failure === 'exhausted') {
          k.state = 'exhausted';
          k.reason = 'No credit left on this account.';
        } else if (failure === 'invalid') {
          k.state = 'invalid';
          k.reason = 'AssemblyAI refused this key.';
        } else {
          k.state = 'cooldown';
          k.reason = 'Too many sessions this minute. Retrying shortly.';
          k.cooldownUntil = now() + COOLDOWN_MS;
        }
        if (activeId === id) activeId = undefined;
      }),
    async addUsage(id, audioSeconds, billedSeconds) {
      const list = await load();
      refresh(list);
      const k = list.find((x) => x.id === id);
      if (!k) return;
      k.usage.audioSeconds += Math.max(0, audioSeconds);
      k.usage.billedSeconds += Math.max(0, billedSeconds);
      dirty = true;
      changed();
      if (now() - lastSave >= SAVE_EVERY_MS) await serial(save).catch(() => undefined);
    },
    async flush() {
      if (dirty) await serial(save).catch(() => undefined);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
