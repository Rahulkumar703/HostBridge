import { and, desc, eq, notInArray, sql } from 'drizzle-orm';
import type { RecentRoom } from '@hostbridge/shared';
import type { Database } from '../db/client';
import { rooms, savedRooms } from '../db/schema';
import { isOpen } from '../rooms';

/** The most rooms remembered per account. */
export const SAVED_ROOMS_MAX = 50;

/**
 * Remembers a room for an account (recent rooms, ADR-0028). Rooms started from a conversation
 * (they have an origin conversation) are not saved: they live in that conversation. Keeps only
 * the newest SAVED_ROOMS_MAX per account.
 */
export async function saveRoom(
  db: Database,
  userId: string,
  room: { id: string; originConversationId: string | null },
): Promise<void> {
  if (room.originConversationId) return;
  await db
    .insert(savedRooms)
    .values({ userId, roomId: room.id })
    .onConflictDoUpdate({
      target: [savedRooms.userId, savedRooms.roomId],
      set: { lastJoinedAt: sql`now()` },
    });
  const keep = db
    .select({ roomId: savedRooms.roomId })
    .from(savedRooms)
    .where(eq(savedRooms.userId, userId))
    .orderBy(desc(savedRooms.lastJoinedAt), desc(savedRooms.roomId))
    .limit(SAVED_ROOMS_MAX);
  await db
    .delete(savedRooms)
    .where(and(eq(savedRooms.userId, userId), notInArray(savedRooms.roomId, keep)));
}

/** The account's saved rooms, newest first. Closed rooms are listed as `ended`. */
export async function listSavedRooms(
  db: Database,
  userId: string,
  now: Date = new Date(),
): Promise<RecentRoom[]> {
  const rows = await db
    .select({ room: rooms, lastJoinedAt: savedRooms.lastJoinedAt })
    .from(savedRooms)
    .innerJoin(rooms, eq(rooms.id, savedRooms.roomId))
    .where(eq(savedRooms.userId, userId))
    .orderBy(desc(savedRooms.lastJoinedAt))
    .limit(SAVED_ROOMS_MAX);
  return rows.map((row) => ({
    code: row.room.code,
    lastJoinedAt: row.lastJoinedAt.toISOString(),
    state: isOpen(row.room, now) ? ('open' as const) : ('ended' as const),
    expiresAt: row.room.expiresAt.toISOString(),
  }));
}

/** Forgets a saved room. Returns whether a row was removed. */
export async function forgetSavedRoom(
  db: Database,
  userId: string,
  roomCode: string,
): Promise<boolean> {
  const target = db.select({ id: rooms.id }).from(rooms).where(eq(rooms.code, roomCode));
  const removed = await db
    .delete(savedRooms)
    .where(and(eq(savedRooms.userId, userId), sql`${savedRooms.roomId} = (${target})`))
    .returning({ roomId: savedRooms.roomId });
  return removed.length > 0;
}
