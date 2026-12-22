import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  ANSWER_MAX_KEYS_PER_PROVIDER,
  answerKeyAddSchema,
  answerKeyFileSchema,
  answerKeyLabelSchema,
  answerKeySecretSchema,
  answerKeyViewSchema,
  type AnswerKeyRecord,
  type AnswerKeyView,
} from '@hostbridge/shared';
import type { SafeStorageLike } from '../secure-store';

/** Several keys for ONE provider (RA-20), the AssemblyAI key-manager pattern with its own file. */

export const EXHAUSTED_RECHECK_MS = 3_600_000;
export const DEFAULT_COOLDOWN_MS = 60_000;

/** The next usable key after `cursor` (wrapping) when rotating, else the first usable one. */
export function pickKey<T>(
  list: readonly T[],
  rotate: boolean,
  cursor: number,
  usable: (item: T) => boolean,
): T | undefined {
  if (!rotate) return list.find(usable);
  for (let n = 1; n <= list.length; n++) {
    const item = list[(((cursor + n) % list.length) + list.length) % list.length];
    if (item !== undefined && usable(item)) return item;
  }
  return undefined;
}

/** The verdict on a key after a failed call (RA-22 to RA-24). */
export type KeyFailure =
  | { kind: 'cooldown'; ms?: number }
  | { kind: 'exhausted'; resetInMs?: number }
  | { kind: 'invalid' };

export interface AnswerKeyManager {
  /** Public view of the keys (never a secret). */
  views(): Promise<AnswerKeyView[]>;
  add(label: string, key: string): Promise<void>;
  rename(id: string, label: string): Promise<void>;
  remove(id: string): Promise<void>;
  setEnabled(id: string, enabled: boolean): Promise<void>;
  move(id: string, direction: 'up' | 'down'): Promise<void>;
  /** Clears exhausted, invalid and cooldown marks. */
  recheck(): Promise<void>;
  /** The first enabled, ready key in order that is not in `skip`; the secret stays in main. */
  acquire(
    skip?: ReadonlySet<string>,
  ): Promise<{ id: string; label: string; secret: string } | null>;
  /** Round-robin on (default) or off (the first ready key in the shown order). */
  setRotation(on: boolean): void;
  /** Whether the provider has any key at all. */
  hasKeys(): Promise<boolean>;
  report(id: string, failure: KeyFailure): Promise<void>;
  /** Counts one request sent with this key; `limits` are the provider's exact daily numbers. */
  recordUse(
    id: string,
    limits?: { limit: number; remaining: number; resetMs?: number },
  ): Promise<void>;
  /** Epoch ms when the first cooling or used-up enabled key is usable again, or null. */
  nextAvailableAt(): Promise<number | null>;
  onChange(listener: () => void): () => void;
}

/**
 * One encrypted file per provider with Electron safeStorage. Without OS encryption nothing is
 * written and adding a key fails: a key in plain text on disk is never an option.
 */
export function createAnswerKeyManager(
  file: string,
  safe: SafeStorageLike,
  now: () => number = Date.now,
  newId: () => string = randomUUID,
): AnswerKeyManager {
  let keys: AnswerKeyRecord[] | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let rotate = true;
  /** Index of the key used last (round-robin); in memory only. */
  let cursor = -1;
  const listeners = new Set<() => void>();

  const serial = <T>(job: () => Promise<T>): Promise<T> => {
    const run = chain.then(job, job);
    chain = run.catch(() => undefined);
    return run;
  };

  async function load(): Promise<AnswerKeyRecord[]> {
    if (keys) return keys;
    let loaded: AnswerKeyRecord[] = [];
    try {
      if (await safe.isAsyncEncryptionAvailable()) {
        const { result } = await safe.decryptStringAsync(await readFile(file));
        const parsed = answerKeyFileSchema.safeParse(JSON.parse(result));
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
  }

  const dayOf = (t: number): string => {
    const d = new Date(t);
    const p = (n: number): string => String(n).padStart(2, '0');
    return `${String(d.getFullYear())}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };

  /** The counts for now: a count from an earlier day or month reads as zero. */
  const usageNow = (k: AnswerKeyRecord): { today: number; month: number } => {
    const day = dayOf(now());
    return {
      today: k.usage?.day === day ? k.usage.dayCount : 0,
      month: k.usage?.month === day.slice(0, 7) ? k.usage.monthCount : 0,
    };
  };

  const changed = (): void => {
    for (const l of listeners) l();
  };

  /** Ends finished cooldowns and used-up quotas. Invalid keys stay until a recheck. */
  function refresh(list: AnswerKeyRecord[]): void {
    const t = now();
    for (const k of list) {
      if ((k.state === 'cooldown' || k.state === 'exhausted') && (k.until ?? 0) <= t) {
        k.state = 'ready';
        delete k.until;
      }
    }
  }

  const mutate = (fn: (list: AnswerKeyRecord[]) => void): Promise<void> =>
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

  const find = (list: AnswerKeyRecord[], id: string): AnswerKeyRecord => {
    const k = list.find((x) => x.id === id);
    if (!k) throw new Error('Unknown key');
    return k;
  };

  return {
    async views() {
      const list = await load();
      refresh(list);
      return list.map((k) =>
        answerKeyViewSchema.parse({
          id: k.id,
          label: k.label,
          last4: k.secret.slice(-4),
          enabled: k.enabled,
          state: k.state,
          usage: usageNow(k),
          // After the reset time the daily counter is full again, so an old reading is dropped.
          ...(k.quota && (k.quota.resetsAt === undefined || k.quota.resetsAt > now())
            ? { quota: k.quota }
            : {}),
          ...(k.until !== undefined && k.state !== 'ready' && k.state !== 'invalid'
            ? { resetsAt: k.until }
            : {}),
        }),
      );
    },
    add: (label, key) =>
      mutate((list) => {
        const parsed = answerKeyAddSchema.omit({ provider: true }).parse({ label, key });
        if (list.length >= ANSWER_MAX_KEYS_PER_PROVIDER) throw new Error('Too many keys');
        const same = list.find((k) => k.secret === parsed.key);
        if (same?.state === 'invalid') {
          // Adding an invalid key again is the user's "I fixed it": it gets a fresh start.
          same.label = parsed.label;
          same.state = 'ready';
          same.enabled = true;
          delete same.until;
          return;
        }
        if (same) throw new Error('That key is already saved');
        list.push({
          id: newId(),
          label: parsed.label,
          secret: answerKeySecretSchema.parse(parsed.key),
          enabled: true,
          state: 'ready',
        });
      }),
    rename: (id, label) =>
      mutate((list) => {
        find(list, id).label = answerKeyLabelSchema.parse(label);
      }),
    remove: (id) =>
      mutate((list) => {
        const i = list.indexOf(find(list, id));
        list.splice(i, 1);
        if (i <= cursor) cursor--; // the cursor keeps pointing just before the same next key
      }),
    setEnabled: (id, enabled) =>
      mutate((list) => {
        const k = find(list, id);
        k.enabled = enabled;
        if (enabled && k.state === 'invalid') {
          k.state = 'ready'; // switching an invalid key on again is an edit: it gets another try
          delete k.until;
        }
      }),
    move: (id, direction) =>
      mutate((list) => {
        const i = list.indexOf(find(list, id));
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
          delete k.until;
        }
      }),
    setRotation(on) {
      rotate = on;
    },
    async acquire(skip) {
      const list = await load();
      refresh(list);
      const k = pickKey(
        list,
        rotate,
        cursor,
        (x) => x.enabled && x.state === 'ready' && !skip?.has(x.id),
      );
      if (k && rotate) cursor = list.indexOf(k);
      return k ? { id: k.id, label: k.label, secret: k.secret } : null;
    },
    async hasKeys() {
      return (await load()).length > 0;
    },
    report: (id, failure) =>
      mutate((list) => {
        const k = list.find((x) => x.id === id);
        if (!k) return;
        if (failure.kind === 'invalid') {
          k.state = 'invalid';
          delete k.until;
        } else if (failure.kind === 'exhausted') {
          k.state = 'exhausted';
          k.until = now() + (failure.resetInMs ?? EXHAUSTED_RECHECK_MS);
        } else {
          k.state = 'cooldown';
          k.until = now() + (failure.ms ?? DEFAULT_COOLDOWN_MS);
        }
      }),
    recordUse: (id, limits) =>
      mutate((list) => {
        const k = list.find((x) => x.id === id);
        if (!k) return;
        const day = dayOf(now());
        const u = usageNow(k);
        k.usage = { day, dayCount: u.today + 1, month: day.slice(0, 7), monthCount: u.month + 1 };
        if (limits) {
          k.quota = {
            limit: limits.limit,
            remaining: limits.remaining,
            ...(limits.resetMs !== undefined ? { resetsAt: now() + limits.resetMs } : {}),
          };
        }
      }),
    async nextAvailableAt() {
      const list = await load();
      refresh(list);
      let best: number | null = null;
      for (const k of list) {
        if (!k.enabled || k.until === undefined) continue;
        if (k.state !== 'cooldown' && k.state !== 'exhausted') continue;
        if (best === null || k.until < best) best = k.until;
      }
      return best;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
