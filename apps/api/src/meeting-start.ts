import { sql } from 'drizzle-orm';
import { mergeMeetingMetadata, parseMeetingMetadata } from '@hostbridge/shared';
import type { Database } from './db/client';
import type { LiveKitGateway } from './livekit-gateway';
import type { Logger } from './logger';

type Deps = { db: Database; logger: Logger; livekit: LiveKitGateway };
type RoomRow = { id: string; code: string; ownerId: string; chatClosed: boolean };

/**
 * Runs `change` with the room metadata text while holding a Postgres advisory lock (released at
 * commit or rollback) so the writers of the metadata (meeting start, chat open or closed) never
 * overwrite each other across API instances. `change` returns the new text, or null for no write.
 */
export async function withRoomMetadata(
  deps: Deps,
  room: { code: string },
  change: (current: string) => Promise<string | null> | string | null,
): Promise<boolean> {
  return deps.db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${'room-metadata:' + room.code}, 0))`,
    );
    const next = await change(await deps.livekit.getRoomMetadata(room.code));
    if (next === null) return false;
    await deps.livekit.setRoomMetadata(room.code, next);
    return true;
  });
}

/**
 * When the first person joins a live room, writes who started the meeting and when into the
 * LiveKit room metadata, so everyone who joins later can show "Meeting started by X at ..." even
 * after the starter left (ADR-0015). Written once: an existing start is never replaced. Other
 * fields already there (chat closed) are kept; the owner's identity and a closed chat from the
 * database are added, because LiveKit drops the metadata when a room empties and closes.
 *
 * Idempotent and serialised per room. The name comes from the signed webhook, not from a client.
 */
export async function recordMeetingStart(
  deps: Deps,
  room: RoomRow,
  startedBy: string,
  startedAt: number,
): Promise<boolean> {
  return withRoomMetadata(deps, room, async (current) => {
    const existing = parseMeetingMetadata(current);
    if (existing?.startedBy !== undefined) return null;
    // Only the first person in: if others are already there, their own join recorded it (or
    // failed, and clients fall back to the earliest present person).
    if ((await deps.livekit.listParticipants(room.code)).length > 1) return null;
    const merged = mergeMeetingMetadata(current, {
      startedBy,
      startedAt,
      ownerIdentity: `user:${room.ownerId}`,
      ...(room.chatClosed && existing?.chatClosed === undefined ? { chatClosed: true } : {}),
    });
    if (merged) deps.logger.info({ roomId: room.id }, 'recorded the meeting start');
    return merged;
  });
}
