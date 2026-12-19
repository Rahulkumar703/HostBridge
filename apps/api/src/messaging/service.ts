import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, lt, ne, or, sql } from 'drizzle-orm';
import {
  CALL_RING_SECONDS,
  DM_CONVERSATIONS_MAX,
  DM_SEARCH_MAX_RESULTS,
  DM_SYNC_MAX_MESSAGES,
  DM_UNREAD_CAP,
  type Conversation,
  type DmCallMedia,
  type DmMessage,
  type DmPeer,
} from '@hostbridge/shared';
import type { Database } from '../db/client';
import { dmConversations, dmMessages, dmProfiles, dmReads, rooms, users } from '../db/schema';
import { isOpen } from '../rooms';

type MessageRow = typeof dmMessages.$inferSelect;

/** The two ids of a pair in the stored order (smaller first, as Postgres compares uuids). */
export function orderPair(a: string, b: string): [string, string] {
  return a.toLowerCase() < b.toLowerCase() ? [a, b] : [b, a];
}

/** Unread counts stop at the cap. */
export function capUnread(count: number): number {
  return Math.max(0, Math.min(DM_UNREAD_CAP, Math.trunc(count)));
}

/** Escapes `\`, `%` and `_` so user text is matched literally by LIKE. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function toDmMessage(row: MessageRow): DmMessage {
  return {
    id: row.id.toString(),
    conversationId: row.conversationId,
    senderId: row.senderId,
    kind: row.kind === 'call_invite' ? 'call_invite' : 'text',
    text: row.body,
    roomCode: row.roomCode,
    callMedia: row.callMedia === 'video' ? 'video' : row.callMedia === 'voice' ? 'voice' : null,
    clientId: row.clientId,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getDiscoverable(db: Database, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ discoverable: dmProfiles.discoverable })
    .from(dmProfiles)
    .where(eq(dmProfiles.userId, userId))
    .limit(1);
  return row?.discoverable ?? true;
}

export async function setDiscoverable(
  db: Database,
  userId: string,
  discoverable: boolean,
): Promise<void> {
  await db
    .insert(dmProfiles)
    .values({ userId, discoverable })
    .onConflictDoUpdate({
      target: dmProfiles.userId,
      set: { discoverable, updatedAt: sql`now()` },
    });
}

/** People whose name starts with the text, or whose email is exactly it. Never the caller. */
export async function searchUsers(db: Database, callerId: string, q: string): Promise<DmPeer[]> {
  const prefix = `${escapeLike(q)}%`;
  return db
    .select({ id: users.id, displayName: users.displayName })
    .from(users)
    .leftJoin(dmProfiles, eq(dmProfiles.userId, users.id))
    .where(
      and(
        ne(users.id, callerId),
        sql`coalesce(${dmProfiles.discoverable}, true)`,
        or(sql`${users.displayName} ilike ${prefix} escape '\\'`, eq(users.email, q.toLowerCase())),
      ),
    )
    .orderBy(asc(users.displayName), asc(users.id))
    .limit(DM_SEARCH_MAX_RESULTS);
}

/** The conversation if the caller is a member of it, else null (the same as "does not exist"). */
export async function findMembership(
  db: Database,
  conversationId: string,
  userId: string,
): Promise<{ id: string; peerId: string } | null> {
  const [row] = await db
    .select({ id: dmConversations.id, userA: dmConversations.userA, userB: dmConversations.userB })
    .from(dmConversations)
    .where(
      and(
        eq(dmConversations.id, conversationId),
        or(eq(dmConversations.userA, userId), eq(dmConversations.userB, userId)),
      ),
    )
    .limit(1);
  if (!row) return null;
  return { id: row.id, peerId: row.userA === userId ? row.userB : row.userA };
}

/**
 * Conversation summaries for one account, newest activity first. With `ids`, only those (that
 * the account belongs to). Unread counts only the other person's messages after the read mark.
 */
export async function conversationSummaries(
  db: Database,
  userId: string,
  ids?: string[],
): Promise<Conversation[]> {
  if (ids && ids.length === 0) return [];
  const unread = sql<number>`(select count(*)::int from (
      select 1 from ${dmMessages}
      where ${dmMessages.conversationId} = ${dmConversations.id}
        and ${dmMessages.senderId} <> ${userId}
        and ${dmMessages.id} > coalesce((select ${dmReads.lastReadId} from ${dmReads}
          where ${dmReads.conversationId} = ${dmConversations.id} and ${dmReads.userId} = ${userId}), 0)
      limit ${DM_UNREAD_CAP}) counted)`;
  const rows = await db
    .select({
      id: dmConversations.id,
      createdAt: dmConversations.createdAt,
      lastMessageAt: dmConversations.lastMessageAt,
      peerId: users.id,
      peerName: users.displayName,
      unread,
    })
    .from(dmConversations)
    .innerJoin(
      users,
      sql`${users.id} = case when ${dmConversations.userA} = ${userId} then ${dmConversations.userB} else ${dmConversations.userA} end`,
    )
    .where(
      and(
        or(eq(dmConversations.userA, userId), eq(dmConversations.userB, userId)),
        ids ? inArray(dmConversations.id, ids) : undefined,
      ),
    )
    .orderBy(sql`${dmConversations.lastMessageAt} desc nulls last`, desc(dmConversations.createdAt))
    .limit(DM_CONVERSATIONS_MAX);
  if (rows.length === 0) return [];

  const lastRows = await db
    .selectDistinctOn([dmMessages.conversationId])
    .from(dmMessages)
    .where(
      inArray(
        dmMessages.conversationId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(dmMessages.conversationId, desc(dmMessages.id));
  const last = new Map(lastRows.map((row) => [row.conversationId, toDmMessage(row)]));

  return rows.map((row) => ({
    id: row.id,
    peer: { id: row.peerId, displayName: row.peerName },
    lastMessage: last.get(row.id) ?? null,
    unread: capUnread(row.unread),
    createdAt: row.createdAt.toISOString(),
    lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
  }));
}

export type OpenResult =
  | { kind: 'ok'; conversationId: string; created: boolean }
  | { kind: 'self' }
  | { kind: 'not_found' };

/** Gets or creates the conversation with another account. */
export async function openConversation(
  db: Database,
  callerId: string,
  targetId: string,
): Promise<OpenResult> {
  if (callerId === targetId) return { kind: 'self' };
  const [userA, userB] = orderPair(callerId, targetId);
  const find = async () => {
    const [row] = await db
      .select({ id: dmConversations.id })
      .from(dmConversations)
      .where(and(eq(dmConversations.userA, userA), eq(dmConversations.userB, userB)))
      .limit(1);
    return row?.id;
  };
  const existing = await find();
  if (existing) return { kind: 'ok', conversationId: existing, created: false };

  // A person who hides from search cannot be started by id either (same answer as "no such").
  const [target] = await db
    .select({ id: users.id })
    .from(users)
    .leftJoin(dmProfiles, eq(dmProfiles.userId, users.id))
    .where(and(eq(users.id, targetId), sql`coalesce(${dmProfiles.discoverable}, true)`))
    .limit(1);
  if (!target) return { kind: 'not_found' };

  const [inserted] = await db
    .insert(dmConversations)
    .values({ userA, userB })
    .onConflictDoNothing({ target: [dmConversations.userA, dmConversations.userB] })
    .returning({ id: dmConversations.id });
  if (inserted) return { kind: 'ok', conversationId: inserted.id, created: true };
  const raced = await find();
  return raced ? { kind: 'ok', conversationId: raced, created: false } : { kind: 'not_found' };
}

/** A page of messages, newest first. `before` is exclusive. One extra row tells if more exist. */
export async function listMessages(
  db: Database,
  conversationId: string,
  before: string | undefined,
  limit: number,
): Promise<{ messages: DmMessage[]; nextBefore: string | null }> {
  const rows = await db
    .select()
    .from(dmMessages)
    .where(
      and(
        eq(dmMessages.conversationId, conversationId),
        before === undefined ? undefined : lt(dmMessages.id, BigInt(before)),
      ),
    )
    .orderBy(desc(dmMessages.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const oldest = page[page.length - 1];
  return {
    messages: page.map(toDmMessage),
    nextBefore: rows.length > limit && oldest ? oldest.id.toString() : null,
  };
}

export type SendResult =
  { kind: 'ok'; message: DmMessage; created: boolean } | { kind: 'conflict' };

/** Stores a text message. The same (sender, clientId) returns the stored message again. */
export async function sendMessage(
  db: Database,
  conversationId: string,
  senderId: string,
  text: string,
  clientId: string,
): Promise<SendResult> {
  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(dmMessages)
      .values({ conversationId, senderId, kind: 'text', body: text, clientId })
      .onConflictDoNothing({ target: [dmMessages.senderId, dmMessages.clientId] })
      .returning();
    if (inserted) {
      await tx
        .update(dmConversations)
        .set({ lastMessageAt: inserted.createdAt })
        .where(eq(dmConversations.id, conversationId));
      return { kind: 'ok', message: toDmMessage(inserted), created: true } as const;
    }
    const [existing] = await tx
      .select()
      .from(dmMessages)
      .where(and(eq(dmMessages.senderId, senderId), eq(dmMessages.clientId, clientId)))
      .limit(1);
    // The same clientId used for another conversation or other text is a client bug.
    if (!existing || existing.conversationId !== conversationId || existing.body !== text) {
      return { kind: 'conflict' } as const;
    }
    return { kind: 'ok', message: toDmMessage(existing), created: false } as const;
  });
}

/** Moves the read mark forward (never back, never past the newest message). */
export async function markRead(
  db: Database,
  conversationId: string,
  userId: string,
  lastReadId: string,
): Promise<void> {
  const [newest] = await db
    .select({ id: sql<string>`coalesce(max(${dmMessages.id}), 0)::text` })
    .from(dmMessages)
    .where(eq(dmMessages.conversationId, conversationId));
  const requested = BigInt(lastReadId);
  const max = BigInt(newest?.id ?? '0');
  const value = requested < max ? requested : max;
  await db
    .insert(dmReads)
    .values({ conversationId, userId, lastReadId: value })
    .onConflictDoUpdate({
      target: [dmReads.conversationId, dmReads.userId],
      set: {
        lastReadId: sql`greatest(${dmReads.lastReadId}, ${value.toString()}::bigint)`,
        updatedAt: sql`now()`,
      },
    });
}

/** A call invitation sent in the last CALL_RING_SECONDS by this person here, if its room is open. */
export async function findRecentCall(
  db: Database,
  conversationId: string,
  senderId: string,
  now: Date = new Date(),
): Promise<DmMessage | null> {
  const since = new Date(now.getTime() - CALL_RING_SECONDS * 1000);
  const rows = await db
    .select({ message: dmMessages, room: rooms })
    .from(dmMessages)
    .innerJoin(rooms, eq(rooms.code, dmMessages.roomCode))
    .where(
      and(
        eq(dmMessages.conversationId, conversationId),
        eq(dmMessages.senderId, senderId),
        eq(dmMessages.kind, 'call_invite'),
        gt(dmMessages.createdAt, since),
      ),
    )
    .orderBy(desc(dmMessages.id))
    .limit(1);
  const row = rows[0];
  return row && isOpen(row.room, now) ? toDmMessage(row.message) : null;
}

/** Stores the invitation and bumps the conversation in one transaction. */
export async function insertCallInvite(
  db: Database,
  conversationId: string,
  senderId: string,
  roomCode: string,
  media: DmCallMedia,
): Promise<DmMessage> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(dmMessages)
      .values({
        conversationId,
        senderId,
        kind: 'call_invite',
        roomCode,
        callMedia: media,
        clientId: randomUUID(),
      })
      .returning();
    if (!row) throw new Error('call invitation was not stored');
    await tx
      .update(dmConversations)
      .set({ lastMessageAt: row.createdAt })
      .where(eq(dmConversations.id, conversationId));
    return toDmMessage(row);
  });
}

/** Messages after `after` in any of the account's conversations, oldest first. */
export async function messagesAfter(
  db: Database,
  userId: string,
  after: string,
): Promise<{ messages: DmMessage[]; hasMore: boolean }> {
  const rows = await db
    .select({ message: dmMessages })
    .from(dmMessages)
    .innerJoin(dmConversations, eq(dmConversations.id, dmMessages.conversationId))
    .where(
      and(
        gt(dmMessages.id, BigInt(after)),
        or(eq(dmConversations.userA, userId), eq(dmConversations.userB, userId)),
      ),
    )
    .orderBy(asc(dmMessages.id))
    .limit(DM_SYNC_MAX_MESSAGES + 1);
  return {
    messages: rows.slice(0, DM_SYNC_MAX_MESSAGES).map((row) => toDmMessage(row.message)),
    hasMore: rows.length > DM_SYNC_MAX_MESSAGES,
  };
}
