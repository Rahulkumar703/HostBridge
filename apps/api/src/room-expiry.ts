import { eq } from 'drizzle-orm';
import { ROOM_LIFETIME_SECONDS, ROOM_MAX_LIFETIME_SECONDS } from '@hostbridge/shared';
import type { Database } from './db/client';
import { rooms } from './db/schema';

interface RoomTimes {
  createdAt: Date;
  expiresAt: Date;
  ownerLastJoinedAt: Date | null;
}

/**
 * When a room ends after someone joins it (ADR-0009, amended 2026-12-24).
 *
 * A room lives 24 hours from the later of its creation and the owner's last join, and never more
 * than 7 days from its creation. Only the owner's joins move that point. Anyone's join undoes the
 * shortening of an empty room (2 hours after the last person left), back to that full time.
 * The end time never moves earlier here.
 */
export function expiryAfterJoin(
  room: RoomTimes,
  byOwner: boolean,
  now: Date,
): { expiresAt: Date; ownerLastJoinedAt: Date | null } {
  const ownerLastJoinedAt = byOwner ? now : room.ownerLastJoinedAt;
  const from = Math.max(room.createdAt.getTime(), ownerLastJoinedAt?.getTime() ?? 0);
  const cap = room.createdAt.getTime() + ROOM_MAX_LIFETIME_SECONDS * 1000;
  const target = Math.min(from + ROOM_LIFETIME_SECONDS * 1000, cap);
  const expiresAt = Math.min(Math.max(room.expiresAt.getTime(), target), cap);
  return { expiresAt: new Date(expiresAt), ownerLastJoinedAt };
}

/**
 * Applies `expiryAfterJoin` for someone who connected to an open room. The row is locked, so a
 * guest joining at the same moment cannot write an older end time over the owner's. A room that
 * ended or expired in the meantime stays closed.
 */
export async function extendOnJoin(
  db: Database,
  roomId: string,
  identity: string,
  now: Date = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    const [room] = await tx.select().from(rooms).where(eq(rooms.id, roomId)).for('update');
    if (!room || room.endedAt !== null || room.expiresAt.getTime() <= now.getTime()) return;
    const next = expiryAfterJoin(room, identity === `user:${room.ownerId}`, now);
    await tx.update(rooms).set(next).where(eq(rooms.id, roomId));
  });
}
