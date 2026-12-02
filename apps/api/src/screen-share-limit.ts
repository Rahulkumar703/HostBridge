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
export async function enforceShareLimit(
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
