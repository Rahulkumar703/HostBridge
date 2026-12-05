import { sql } from 'drizzle-orm';
import { ROOM_MAX_SHARERS } from '@hostbridge/shared';
import { audit } from './audit';
import type { Database } from './db/client';
import type { LiveKitGateway } from './livekit-gateway';
import type { Logger } from './logger';

/**
 * Keeps at most ROOM_MAX_SHARERS screen shares running in a room (FR-03, ADR-0008). The app
 * blocks a fourth share in the UI; this is the server side that cannot be bypassed.
 *
 * Verified against LiveKit: taking SCREEN_SHARE out of a person's allowed sources unpublishes
 * their running share at once and refuses new ones until the permission is given back.
 *
 * It reads the real state from the server each time (no counter that could drift):
 *  - too many sharers: revoke the one that just published (the others keep their shares);
 *  - the room is full of shares: also revoke everyone else, closing the race between two people
 *    starting at the same moment;
 *  - a slot is free: give the permission back to everyone who lacks it.
 */
async function enforceOnce(
  deps: { db: Database; logger: Logger; livekit: LiveKitGateway },
  room: { id: string; code: string },
  triggeredBy: string | undefined,
): Promise<void> {
  const { db, logger, livekit } = deps;
  const states = await livekit.listShareStates(room.code);
  let sharers = states.filter((s) => s.sharing);
  const revoked = new Set<string>();

  if (sharers.length > ROOM_MAX_SHARERS) {
    const surplus = sharers.length - ROOM_MAX_SHARERS;
    // The newcomer first; if the trigger is unclear, the last ones in the list.
    const ordered = [
      ...sharers.filter((s) => s.identity === triggeredBy),
      ...sharers.filter((s) => s.identity !== triggeredBy).reverse(),
    ];
    for (const victim of ordered.slice(0, surplus)) {
      await livekit.setScreenSharePermission(room.code, victim.identity, false);
      revoked.add(victim.identity);
      logger.info({ roomId: room.id }, 'blocked a screen share above the limit');
      await audit(db, logger, {
        event: 'screen_share_blocked',
        actorIdentity: victim.identity,
        roomId: room.id,
      });
    }
    sharers = sharers.filter((s) => !revoked.has(s.identity));
  }

  const full = sharers.length >= ROOM_MAX_SHARERS;
  for (const state of states) {
    if (revoked.has(state.identity) || state.sharing) continue;
    if (full && state.canShare) {
      await livekit.setScreenSharePermission(room.code, state.identity, false);
    } else if (!full && !state.canShare) {
      await livekit.setScreenSharePermission(room.code, state.identity, true);
    }
  }
}

/**
 * One lock per room for every read-modify-write of a person's LiveKit permissions (screen share
 * and chat), held for a whole transaction. Without it a stale write of one kind could undo the
 * other (for example give chat back to someone the owner silenced).
 */
export function withPermissionsLock<T>(
  db: Database,
  code: string,
  run: () => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    // The prefix separates this lock from other uses; hashtextextended gives the 64-bit key from the room code.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${'share-limit:' + code}, 0))`,
    );
    return run();
  });
}

/** One run at a time per room in this process (saves pool connections waiting for the lock). */
const queues = new Map<string, Promise<void>>();

/**
 * Serialised per room across every API instance: a Postgres transaction-level advisory lock keyed
 * on the room code is held for the whole run (released at commit or rollback, also if the
 * connection drops). Idempotent. After permissions were given back it reads the server again and
 * revokes any surplus, which closes the race where a grant and a new share overlap.
 */
export function enforceShareLimit(
  deps: { db: Database; logger: Logger; livekit: LiveKitGateway },
  room: { id: string; code: string },
  triggeredBy: string | undefined,
): Promise<void> {
  const run = () =>
    withPermissionsLock(deps.db, room.code, async () => {
      await enforceOnce(deps, room, triggeredBy);
      // Re-check after granting: a share that started meanwhile is caught here.
      await enforceOnce(deps, room, triggeredBy);
    });
  const previous = queues.get(room.code) ?? Promise.resolve();
  const next = previous.then(run, run);
  const tail = next.catch(() => undefined);
  queues.set(room.code, tail);
  void tail.then(() => {
    if (queues.get(room.code) === tail) queues.delete(room.code);
  });
  return next;
}
