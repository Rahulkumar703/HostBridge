import { and, eq, inArray, isNotNull, lt, lte, or, sql } from 'drizzle-orm';
import { DM_RETENTION_DAYS_DEFAULT } from '@hostbridge/shared';
import type { Database } from '../db/client';
import { dmConversations, dmMessages, rooms } from '../db/schema';

/** DM_RETENTION_DAYS (1..3650), default 365. A bad value falls back to the default. */
export function retentionDays(env: Record<string, string | undefined> = process.env): number {
  const raw = env['DM_RETENTION_DAYS'];
  if (raw === undefined || raw.trim() === '') return DM_RETENTION_DAYS_DEFAULT;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 && value <= 3650 ? value : DM_RETENTION_DAYS_DEFAULT;
}

/** Deletes messages older than `days`. Returns how many were deleted. */
export async function purgeOldMessages(
  db: Database,
  days: number,
  now: Date = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - days * 24 * 3600 * 1000);
  const deleted = await db
    .delete(dmMessages)
    .where(lt(dmMessages.createdAt, cutoff))
    .returning({ id: dmMessages.id });
  return deleted.length;
}

/**
 * Deletes the group chats (and, by cascade, their messages, members and read marks) of rooms
 * that are no longer open: ended or expired (ADR-0028). Returns how many chats were deleted.
 */
export async function closeRoomChats(db: Database): Promise<number> {
  const closed = db
    .select({ id: rooms.id })
    .from(rooms)
    .where(or(isNotNull(rooms.endedAt), lte(rooms.expiresAt, sql`now()`)));
  const deleted = await db
    .delete(dmConversations)
    .where(and(eq(dmConversations.kind, 'room'), inArray(dmConversations.roomId, closed)))
    .returning({ id: dmConversations.id });
  return deleted.length;
}
