import { randomUUID } from 'node:crypto';
import { and, count, eq, gt, isNotNull, isNull } from 'drizzle-orm';
import { generateRoomCode, ROOM_LIFETIME_SECONDS } from '@hostbridge/shared';
import type { Database } from './db/client';
import { roomParticipants, rooms, type Room } from './db/schema';

/** A room can still be joined: not ended and not expired. */
export function isOpen(room: Room, now: Date = new Date()): boolean {
  return room.endedAt === null && room.expiresAt.getTime() > now.getTime();
}

export async function findRoomByCode(db: Database, code: string): Promise<Room | null> {
  const [room] = await db.select().from(rooms).where(eq(rooms.code, code)).limit(1);
  return room ?? null;
}

export type CreateRoomResult =
  { kind: 'ok'; room: Room } | { kind: 'too_many_open' } | { kind: 'too_many_today' };

/** Creates a room for an account, within the per-account limits (decision D-17). */
export async function createRoom(
  db: Database,
  ownerId: string,
  limits: { maxOpenRoomsPerAccount: number; maxRoomsPerAccountPerDay: number },
  now: Date = new Date(),
  options: { originConversationId?: string } = {},
): Promise<CreateRoomResult> {
  const { originConversationId } = options;
  // Rooms made for a chat call are exempt: they neither count toward the limits nor are refused by
  // them (the calls route has its own per-account rate limit). Only manual rooms count.
  if (!originConversationId) {
    const [open] = await db
      .select({ value: count() })
      .from(rooms)
      .where(
        and(
          eq(rooms.ownerId, ownerId),
          isNull(rooms.originConversationId),
          isNull(rooms.endedAt),
          gt(rooms.expiresAt, now),
        ),
      );
    if ((open?.value ?? 0) >= limits.maxOpenRoomsPerAccount) return { kind: 'too_many_open' };

    const dayAgo = new Date(now.getTime() - 24 * 3600 * 1000);
    const [today] = await db
      .select({ value: count() })
      .from(rooms)
      .where(
        and(
          eq(rooms.ownerId, ownerId),
          isNull(rooms.originConversationId),
          gt(rooms.createdAt, dayAgo),
        ),
      );
    if ((today?.value ?? 0) >= limits.maxRoomsPerAccountPerDay) return { kind: 'too_many_today' };
  }

  // A collision on the unique code is astronomically unlikely, but retrying is cheap.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const [room] = await db
      .insert(rooms)
      .values({
        code: generateRoomCode(),
        ownerId,
        originConversationId: originConversationId ?? null,
        expiresAt: new Date(now.getTime() + ROOM_LIFETIME_SECONDS * 1000),
      })
      .onConflictDoNothing({ target: rooms.code })
      .returning();
    if (room) return { kind: 'ok', room };
  }
  throw new Error('could not generate a unique room code');
}

/** Has the owner removed this identity from this room? */
export async function isBlocked(db: Database, roomId: string, identity: string): Promise<boolean> {
  const [row] = await db
    .select({ id: roomParticipants.id })
    .from(roomParticipants)
    .where(
      and(
        eq(roomParticipants.roomId, roomId),
        eq(roomParticipants.identity, identity),
        isNotNull(roomParticipants.removedAt),
      ),
    )
    .limit(1);
  return row !== undefined;
}

export async function recordJoin(
  db: Database,
  input: { roomId: string; userId: string | null; identity: string; displayName: string },
): Promise<void> {
  await db.insert(roomParticipants).values(input);
}

export function newGuestIdentity(): string {
  return `guest:${randomUUID()}`;
}
