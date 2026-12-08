import { createHash } from 'node:crypto';
import {
  appendFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import {
  HISTORY_LIMITS,
  historyBatchSchema,
  type HistoryBatch,
  type HistoryEntry,
  type HistorySessionSummary,
  type HistorySummary,
} from '@hostbridge/shared';
import type { SafeStorageLike } from '../secure-store';

/**
 * Owner room history on disk. One file per account and room (name = hash, so nothing readable is in
 * the file name). Each line is base64 of one safeStorage-encrypted batch, so an append is cheap and
 * a damaged line costs only that line. Without OS encryption nothing is written. Only counts and
 * byte sizes are ever logged, never text.
 */
export interface HistoryStoreDeps {
  dir: string;
  safe: SafeStorageLike;
  now?: () => number;
  log?: (message: string, fields?: Record<string, number>) => void;
}

export interface HistoryStore {
  /** Saves entries. Resolves false when nothing was written (no encryption). */
  append(
    account: string,
    code: string,
    session: string,
    entries: readonly HistoryEntry[],
  ): Promise<boolean>;
  read(account: string, code: string, session?: string): Promise<HistoryEntry[]>;
  /** The room's meetings, newest start first. */
  sessions(account: string, code: string): Promise<HistorySessionSummary[]>;
  /** Deletes only one meeting's entries of a room. */
  removeSession(account: string, code: string, session: string): Promise<void>;
  summary(account: string, code: string): Promise<HistorySummary>;
  remove(account: string, code: string): Promise<void>;
  /** Deletes this account's files whose room is not in `liveCodes`. */
  prune(account: string, liveCodes: readonly string[]): Promise<number>;
  /** Deletes every file of one account. */
  removeAccount(account: string): Promise<number>;
  removeAll(): Promise<void>;
  /** Drops entries older than the age cap in every file (app start). */
  pruneAge(): Promise<void>;
}

const EXT = '.hbh';
/** Files not written for this long hold only expired entries (24 h + 15 min grace). */
const FILE_EXPIRY_MS = HISTORY_LIMITS.maxAgeMs + 15 * 60 * 1000;

export function historyFileName(account: string, code: string): string {
  return createHash('sha256').update(`${account}|${code}`).digest('hex').slice(0, 32) + EXT;
}

const entryBytes = (e: HistoryEntry): number => JSON.stringify(e).length;

export function createHistoryStore(deps: HistoryStoreDeps): HistoryStore {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => undefined);
  const chains = new Map<string, Promise<unknown>>();
  /** Entry count and size per file, so an append does not read the file. */
  const meta = new Map<string, { count: number; bytes: number }>();

  /** One job at a time per file. */
  function serial<T>(file: string, job: () => Promise<T>): Promise<T> {
    const run = (chains.get(file) ?? Promise.resolve()).then(job, job);
    const tail = run.catch(() => undefined);
    chains.set(file, tail);
    void tail.then(() => {
      if (chains.get(file) === tail) chains.delete(file);
    });
    return run;
  }

  const path = (file: string): string => join(deps.dir, file);

  async function available(): Promise<boolean> {
    try {
      return await deps.safe.isAsyncEncryptionAvailable();
    } catch {
      return false;
    }
  }

  async function encodeBatch(batch: HistoryBatch): Promise<string> {
    const enc = await deps.safe.encryptStringAsync(JSON.stringify(batch));
    return enc.toString('base64');
  }

  /** Every readable batch of a file. A file with lines but none readable is deleted. */
  async function readBatches(file: string): Promise<HistoryBatch[]> {
    let text: string;
    try {
      text = await readFile(path(file), 'utf8');
    } catch {
      return [];
    }
    const lines = text.split('\n').filter((l) => l.length > 0);
    if (lines.length === 0) return [];
    if (!(await available())) return [];
    const batches: HistoryBatch[] = [];
    for (const line of lines) {
      try {
        const { result } = await deps.safe.decryptStringAsync(Buffer.from(line, 'base64'));
        const parsed = historyBatchSchema.safeParse(JSON.parse(result));
        if (parsed.success) batches.push(parsed.data);
      } catch {
        // a damaged line is skipped
      }
    }
    if (batches.length === 0) {
      await rm(path(file), { force: true });
      meta.delete(file);
      log('history.file.deleted', { reason: 1 });
    }
    return batches;
  }

  interface Tagged {
    session: string;
    entry: HistoryEntry;
  }

  /** Entries of one room with their session, oldest first, expired ones left out. */
  const liveTagged = (batches: HistoryBatch[], account: string, code: string): Tagged[] => {
    const cutoff = now() - HISTORY_LIMITS.maxAgeMs;
    return batches
      .filter((b) => b.account === account && b.code === code)
      .flatMap((b) => b.entries.map((entry) => ({ session: b.session, entry })))
      .filter((t) => t.entry.t >= cutoff);
  };

  /** Entries of one room, oldest first, expired ones left out; one session when given. */
  const live = (
    batches: HistoryBatch[],
    account: string,
    code: string,
    session?: string,
  ): HistoryEntry[] =>
    liveTagged(batches, account, code)
      .filter((t) => session === undefined || t.session === session)
      .map((t) => t.entry);

  /** Writes the whole file again (temp file, then rename), one batch per run of one session. */
  async function rewrite(
    file: string,
    account: string,
    code: string,
    tagged: Tagged[],
  ): Promise<void> {
    if (tagged.length === 0) {
      await rm(path(file), { force: true });
      meta.delete(file);
      return;
    }
    const groups: { session: string; entries: HistoryEntry[] }[] = [];
    for (const t of tagged) {
      const last = groups[groups.length - 1];
      if (last && last.session === t.session) last.entries.push(t.entry);
      else groups.push({ session: t.session, entries: [t.entry] });
    }
    const lines: string[] = [];
    for (const g of groups) lines.push(await encodeBatch({ v: 1, account, code, ...g }));
    const temp = `${path(file)}.tmp`;
    await writeFile(temp, `${lines.join('\n')}\n`);
    await rename(temp, path(file));
    meta.set(file, {
      count: tagged.length,
      bytes: tagged.reduce((n, t) => n + entryBytes(t.entry), 0),
    });
  }

  /** Keeps the newest entries that fit the per-room caps. */
  function trim(entries: Tagged[]): Tagged[] {
    let start = Math.max(0, entries.length - HISTORY_LIMITS.maxEntriesPerRoom);
    let bytes = 0;
    for (let i = entries.length - 1; i >= start; i--) {
      bytes += entryBytes((entries[i] as Tagged).entry);
      if (bytes > HISTORY_LIMITS.maxBytesPerRoom) {
        start = i + 1;
        break;
      }
    }
    return entries.slice(start);
  }

  async function enforceTotal(keep: string): Promise<void> {
    let names: string[];
    try {
      names = (await readdir(deps.dir)).filter((n) => n.endsWith(EXT));
    } catch {
      return;
    }
    const sizes = await Promise.all(
      names.map(async (name) => {
        try {
          const s = await stat(path(name));
          return { name, size: s.size, mtime: s.mtimeMs };
        } catch {
          return { name, size: 0, mtime: 0 };
        }
      }),
    );
    let total = sizes.reduce((n, f) => n + f.size, 0);
    if (total <= HISTORY_LIMITS.maxBytesTotal) return;
    for (const f of sizes.sort((a, b) => a.mtime - b.mtime)) {
      if (total <= HISTORY_LIMITS.maxBytesTotal) break;
      if (f.name === keep) continue;
      await serial(f.name, async () => {
        await rm(path(f.name), { force: true });
        meta.delete(f.name);
      });
      total -= f.size;
      log('history.total.trimmed', { bytes: f.size });
    }
  }

  async function loadMeta(file: string, account: string, code: string) {
    let m = meta.get(file);
    if (!m) {
      const entries = live(await readBatches(file), account, code);
      m = { count: entries.length, bytes: entries.reduce((n, e) => n + entryBytes(e), 0) };
      meta.set(file, m);
    }
    return m;
  }

  /** Files with their first readable batch (account and code), for scans. */
  async function listFiles(): Promise<string[]> {
    try {
      return (await readdir(deps.dir)).filter((n) => n.endsWith(EXT));
    } catch {
      return [];
    }
  }

  async function owner(file: string): Promise<{ account: string; code: string } | null> {
    const first = (await readBatches(file))[0];
    return first ? { account: first.account, code: first.code } : null;
  }

  return {
    async append(account, code, session, entries) {
      if (entries.length === 0 || !(await available())) return false;
      const file = historyFileName(account, code);
      return serial(file, async () => {
        await mkdir(deps.dir, { recursive: true });
        const m = await loadMeta(file, account, code);
        const line = await encodeBatch({ v: 1, account, code, session, entries: [...entries] });
        await appendFile(path(file), `${line}\n`);
        m.count += entries.length;
        m.bytes += entries.reduce((n, e) => n + entryBytes(e), 0);
        if (
          m.count > HISTORY_LIMITS.maxEntriesPerRoom ||
          m.bytes > HISTORY_LIMITS.maxBytesPerRoom
        ) {
          const all = trim(liveTagged(await readBatches(file), account, code));
          await rewrite(file, account, code, all);
          log('history.room.rewritten', { entries: all.length });
        }
        log('history.appended', { entries: entries.length, bytes: m.bytes });
        return true;
      }).then(async (ok) => {
        await enforceTotal(file);
        return ok;
      });
    },
    read(account, code, session) {
      const file = historyFileName(account, code);
      return serial(file, async () => live(await readBatches(file), account, code, session));
    },
    sessions(account, code) {
      const file = historyFileName(account, code);
      return serial(file, async () => {
        const by = new Map<string, HistorySessionSummary>();
        for (const { session, entry } of liveTagged(await readBatches(file), account, code)) {
          const s = by.get(session) ?? {
            session,
            start: entry.t,
            end: entry.t,
            count: 0,
            answers: 0,
          };
          s.start = Math.min(s.start, entry.t);
          s.end = Math.max(s.end, entry.t);
          s.count++;
          if (entry.kind === 'answer') s.answers++;
          by.set(session, s);
        }
        return [...by.values()].sort((a, b) => b.start - a.start);
      });
    },
    removeSession(account, code, session) {
      const file = historyFileName(account, code);
      return serial(file, async () => {
        const all = liveTagged(await readBatches(file), account, code);
        const kept = all.filter((t) => t.session !== session);
        if (kept.length !== all.length) await rewrite(file, account, code, kept);
      });
    },
    async summary(account, code) {
      const entries = await this.read(account, code);
      return {
        count: entries.length,
        bytes: entries.reduce((n, e) => n + entryBytes(e), 0),
        oldest: entries[0]?.t ?? null,
        newest: entries[entries.length - 1]?.t ?? null,
      };
    },
    remove(account, code) {
      const file = historyFileName(account, code);
      return serial(file, async () => {
        await rm(path(file), { force: true });
        meta.delete(file);
      });
    },
    async prune(account, liveCodes) {
      let removed = 0;
      for (const file of await listFiles()) {
        await serial(file, async () => {
          const who = await owner(file);
          if (who && who.account === account && !liveCodes.includes(who.code)) {
            await rm(path(file), { force: true });
            meta.delete(file);
            removed++;
          }
        });
      }
      log('history.pruned', { files: removed });
      return removed;
    },
    async removeAccount(account) {
      let removed = 0;
      for (const file of await listFiles()) {
        await serial(file, async () => {
          const who = await owner(file);
          if (who?.account === account) {
            await rm(path(file), { force: true });
            meta.delete(file);
            removed++;
          }
        });
      }
      log('history.account.deleted', { files: removed });
      return removed;
    },
    async removeAll() {
      for (const file of await listFiles()) {
        await serial(file, async () => {
          await rm(path(file), { force: true });
          meta.delete(file);
        });
      }
      for (const name of await readdir(deps.dir).catch(() => [] as string[])) {
        if (name.endsWith(`${EXT}.tmp`)) await rm(path(name), { force: true });
      }
    },
    async pruneAge() {
      const cutoff = now() - HISTORY_LIMITS.maxAgeMs;
      for (const file of await listFiles()) {
        await serial(file, async () => {
          let mtime: number;
          try {
            mtime = (await stat(path(file))).mtimeMs;
          } catch {
            return;
          }
          if (now() - mtime > FILE_EXPIRY_MS) {
            await rm(path(file), { force: true }); // nothing in it can be newer than the cutoff
            meta.delete(file);
            return;
          }
          const batches = await readBatches(file);
          const first = batches[0];
          if (!first) return;
          const all = batches.flatMap((b) =>
            b.entries.map((entry) => ({ session: b.session, entry })),
          );
          const kept = all.filter((t) => t.entry.t >= cutoff);
          if (kept.length !== all.length) {
            await rewrite(file, first.account, first.code, kept);
            log('history.age.pruned', { dropped: all.length - kept.length });
          }
        });
      }
    },
  };
}
