import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { ROOM_MAX_SHARERS } from '@hostbridge/shared';
import { createDatabase } from './db/client';
import { createLogger } from './logger';
import { enforceShareLimit } from './screen-share-limit';
import { FakeLiveKit } from './test-support';
import { testDatabaseUrl } from './test-db-setup';

// Two "API instances": separate pools and a second, freshly loaded copy of the module (so the
// in-process queue is not shared). Only the Postgres advisory lock can order them.
vi.resetModules();
const { enforceShareLimit: enforceOnB } = await import('./screen-share-limit');
const a = createDatabase(testDatabaseUrl(), { max: 3 });
const b = createDatabase(testDatabaseUrl(), { max: 3 });
afterAll(async () => {
  await a.pool.end();
  await b.pool.end();
});

const logger = createLogger('silent');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A LiveKit fake whose reads are slow, so unlocked concurrent runs would interleave. */
class SlowLiveKit extends FakeLiveKit {
  active = 0;
  maxActive = 0;
  override async listShareStates(code: string) {
    this.active++;
    this.maxActive = Math.max(this.maxActive, this.active);
    const result = await super.listShareStates(code);
    await sleep(60);
    this.active--;
    return result;
  }
}

describe('enforceShareLimit across API instances (Postgres advisory lock)', () => {
  it('enforces the limit when two instances run at the same moment', async () => {
    const code = `int-${Date.now()}-a`;
    const livekit = new SlowLiveKit();
    for (let i = 0; i < 5; i++) livekit.join(code, `p${i}`);
    for (let i = 0; i < 5; i++) livekit.startShare(code, `p${i}`);
    const room = { id: '00000000-0000-0000-0000-000000000001', code };
    await Promise.all([
      enforceShareLimit({ db: a.db, logger, livekit }, room, 'p4'),
      enforceOnB({ db: b.db, logger, livekit }, room, 'p3'),
    ]);
    expect(livekit.sharing.size).toBe(ROOM_MAX_SHARERS);
  });

  it('never lets two instances run a room at once, but different rooms in parallel', async () => {
    const code1 = `int-${Date.now()}-b1`;
    const code2 = `int-${Date.now()}-b2`;
    const same = new SlowLiveKit();
    same.join(code1, 'p0');
    const room1 = { id: '00000000-0000-0000-0000-000000000002', code: code1 };
    await Promise.all([
      enforceShareLimit({ db: a.db, logger, livekit: same }, room1, 'p0'),
      enforceOnB({ db: b.db, logger, livekit: same }, room1, 'p0'),
    ]);
    expect(same.maxActive).toBe(1);

    const other = new SlowLiveKit();
    other.join(code1, 'p0');
    other.join(code2, 'p0');
    await Promise.all([
      enforceShareLimit(
        { db: a.db, logger, livekit: other },
        { id: '00000000-0000-0000-0000-000000000003', code: code1 },
        'p0',
      ),
      enforceShareLimit(
        { db: b.db, logger, livekit: other },
        { id: '00000000-0000-0000-0000-000000000004', code: code2 },
        'p0',
      ),
    ]);
    expect(other.maxActive).toBe(2);
  });

  it('releases the lock after a failed run', async () => {
    const code = `int-${Date.now()}-c`;
    const livekit = new FakeLiveKit();
    livekit.join(code, 'p0');
    const room = { id: '00000000-0000-0000-0000-000000000005', code };
    const original = livekit.listShareStates.bind(livekit);
    livekit.listShareStates = () => Promise.reject(new Error('down'));
    await expect(enforceShareLimit({ db: a.db, logger, livekit }, room, 'p0')).rejects.toThrow(
      'down',
    );
    livekit.listShareStates = original;
    await expect(enforceOnB({ db: b.db, logger, livekit }, room, 'p0')).resolves.toBeUndefined();
    const held = await b.db.execute(
      sql`select count(*)::int as n from pg_locks where locktype = 'advisory' and granted`,
    );
    expect(held.rows[0]?.['n']).toBe(0);
  });
});
