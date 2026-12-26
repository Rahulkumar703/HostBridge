import { randomUUID } from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import {
  CALL_RING_SECONDS,
  DM_CONVERSATIONS_MAX,
  DM_ONLINE_MAX,
  DM_SEARCH_MAX_RESULTS,
  DM_SYNC_MAX_MESSAGES,
  DM_UNREAD_CAP,
  ROOM_MEMBERS_MAX,
  roomTitle,
  subtitleCardSchema,
  subtitlePreview,
  type SubtitleCard,
  type AnyConversation,
  type CallOutcome,
  type DmCallMedia,
  type DmMessage,
  type DmPeer,
  type Receipt,
} from '@hostbridge/shared';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '../db/client';
import {
  dmConversations,
  dmMembers,
  dmMessages,
  dmProfiles,
  dmReads,
  rooms,
  users,
} from '../db/schema';
import { isOpen } from '../rooms';
import { withCalls } from './call-outcome';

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
  if (row.deletedAt) {
    // A tombstone: who and when stay, what was said does not.
    return {
      id: row.id.toString(),
      conversationId: row.conversationId,
      senderId: row.senderId,
      kind: row.kind === 'subtitle' ? 'subtitle' : 'text',
      text: null,
      roomCode: null,
      callMedia: null,
      clientId: row.clientId,
      createdAt: row.createdAt.toISOString(),
      subtitle: null,
      deleted: true,
    };
  }
  return {
    id: row.id.toString(),
    conversationId: row.conversationId,
    senderId: row.senderId,
    kind:
      row.kind === 'call_invite' ? 'call_invite' : row.kind === 'subtitle' ? 'subtitle' : 'text',
    text: row.body,
    roomCode: row.roomCode,
    callMedia: row.callMedia === 'video' ? 'video' : row.callMedia === 'voice' ? 'voice' : null,
    clientId: row.clientId,
    createdAt: row.createdAt.toISOString(),
    subtitle: row.kind === 'subtitle' ? parseCard(row.subtitle) : null,
    deleted: false,
  };
}

function parseCard(value: unknown): SubtitleCard | null {
  const parsed = subtitleCardSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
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

/** A room chat is only readable while its room is open (ADR-0028). */
const conversationOpen = sql`(${dmConversations.kind} = 'direct' or (${rooms.endedAt} is null and ${rooms.expiresAt} > now()))`;

export interface Membership {
  id: string;
  kind: 'direct' | 'room';
  roomId: string | null;
  /** Messages with an id up to this are hidden from this member. */
  visibleFromId: bigint;
}

/** The conversation if the caller is a member of it, else null (the same as "does not exist"). */
export async function findMembership(
  db: Database,
  conversationId: string,
  userId: string,
): Promise<Membership | null> {
  const [row] = await db
    .select({
      id: dmConversations.id,
      kind: dmConversations.kind,
      roomId: dmConversations.roomId,
      visibleFromId: dmMembers.visibleFromId,
    })
    .from(dmMembers)
    .innerJoin(dmConversations, eq(dmConversations.id, dmMembers.conversationId))
    .leftJoin(rooms, eq(rooms.id, dmConversations.roomId))
    .where(
      and(
        eq(dmMembers.conversationId, conversationId),
        eq(dmMembers.userId, userId),
        conversationOpen,
      ),
    )
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    kind: row.kind === 'room' ? 'room' : 'direct',
    roomId: row.roomId,
    visibleFromId: row.visibleFromId,
  };
}

/**
 * Conversation summaries for one account, newest activity first. With `ids`, only those (that
 * the account belongs to). Unread counts only other people's messages after the read mark and
 * after the point the member can see from. Room chats of closed rooms are never listed.
 */
export async function conversationSummaries(
  db: Database,
  userId: string,
  ids?: string[],
): Promise<AnyConversation[]> {
  if (ids && ids.length === 0) return [];
  const unread = sql<number>`(select count(*)::int from (
      select 1 from ${dmMessages}
      where ${dmMessages.conversationId} = ${dmConversations.id}
        and ${dmMessages.senderId} <> ${userId}
        and ${dmMessages.id} > greatest(${dmMembers.visibleFromId}, coalesce((select ${dmReads.lastReadId} from ${dmReads}
          where ${dmReads.conversationId} = ${dmConversations.id} and ${dmReads.userId} = ${userId}), 0))
      limit ${DM_UNREAD_CAP}) counted)`;
  const rows = await db
    .select({
      id: dmConversations.id,
      kind: dmConversations.kind,
      createdAt: dmConversations.createdAt,
      lastMessageAt: dmConversations.lastMessageAt,
      peerId: users.id,
      peerName: users.displayName,
      roomCode: rooms.code,
      ownerId: rooms.ownerId,
      chatClosed: rooms.chatClosed,
      unread,
    })
    .from(dmMembers)
    .innerJoin(dmConversations, eq(dmConversations.id, dmMembers.conversationId))
    .leftJoin(rooms, eq(rooms.id, dmConversations.roomId))
    .leftJoin(
      users,
      sql`${users.id} = case when ${dmConversations.userA} = ${userId} then ${dmConversations.userB} else ${dmConversations.userA} end`,
    )
    .where(
      and(
        eq(dmMembers.userId, userId),
        conversationOpen,
        ids ? inArray(dmConversations.id, ids) : undefined,
      ),
    )
    .orderBy(sql`${dmConversations.lastMessageAt} desc nulls last`, desc(dmConversations.createdAt))
    .limit(DM_CONVERSATIONS_MAX);
  if (rows.length === 0) return [];

  const rowIds = rows.map((row) => row.id);
  const lastRows = await db
    .selectDistinctOn([dmMessages.conversationId], getTableColumns(dmMessages))
    .from(dmMessages)
    .innerJoin(
      dmMembers,
      and(eq(dmMembers.conversationId, dmMessages.conversationId), eq(dmMembers.userId, userId)),
    )
    .where(
      and(inArray(dmMessages.conversationId, rowIds), gt(dmMessages.id, dmMembers.visibleFromId)),
    )
    .orderBy(dmMessages.conversationId, desc(dmMessages.id));
  const lastMessages = await withCalls(db, lastRows.map(toDmMessage));
  const last = new Map(lastMessages.map((message) => [message.conversationId, message]));

  const roomIds = rows.filter((row) => row.kind === 'room').map((row) => row.id);
  const membersByRoom = new Map<string, Array<{ id: string; displayName: string }>>();
  if (roomIds.length > 0) {
    const memberRows = await db
      .select({
        conversationId: dmMembers.conversationId,
        id: users.id,
        displayName: users.displayName,
      })
      .from(dmMembers)
      .innerJoin(users, eq(users.id, dmMembers.userId))
      .where(inArray(dmMembers.conversationId, roomIds))
      .orderBy(asc(dmMembers.joinedAt), asc(users.id));
    for (const member of memberRows) {
      const list = membersByRoom.get(member.conversationId) ?? [];
      list.push({ id: member.id, displayName: member.displayName });
      membersByRoom.set(member.conversationId, list);
    }
  }

  const result: AnyConversation[] = [];
  for (const row of rows) {
    const common = {
      id: row.id,
      lastMessage: last.get(row.id) ?? null,
      unread: capUnread(row.unread),
      createdAt: row.createdAt.toISOString(),
      lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
    };
    if (row.kind === 'room' && row.roomCode && row.ownerId) {
      const members = membersByRoom.get(row.id) ?? [];
      result.push({
        ...common,
        kind: 'room',
        code: row.roomCode,
        title: roomTitle({ code: row.roomCode, memberCount: members.length }),
        memberCount: members.length,
        members: members.slice(0, ROOM_MEMBERS_MAX),
        ownerId: row.ownerId,
        closed: row.chatClosed ?? false,
      });
    } else if (row.peerId && row.peerName !== null) {
      result.push({
        ...common,
        kind: 'direct',
        peer: { id: row.peerId, displayName: row.peerName },
      });
    }
  }
  return result;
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
      .where(
        and(
          eq(dmConversations.kind, 'direct'),
          eq(dmConversations.userA, userA),
          eq(dmConversations.userB, userB),
        ),
      )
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

  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(dmConversations)
      .values({ userA, userB })
      .onConflictDoNothing({ target: [dmConversations.userA, dmConversations.userB] })
      .returning({ id: dmConversations.id });
    if (row) {
      await tx.insert(dmMembers).values([
        { conversationId: row.id, userId: userA },
        { conversationId: row.id, userId: userB },
      ]);
    }
    return row;
  });
  if (inserted) return { kind: 'ok', conversationId: inserted.id, created: true };
  const raced = await find();
  return raced ? { kind: 'ok', conversationId: raced, created: false } : { kind: 'not_found' };
}

/** A page of messages, newest first. `before` is exclusive. One extra row tells if more exist. */
export async function listMessages(
  db: Database,
  conversation: { id: string; visibleFromId: bigint },
  before: string | undefined,
  limit: number,
): Promise<{ messages: DmMessage[]; nextBefore: string | null }> {
  const rows = await db
    .select()
    .from(dmMessages)
    .where(
      and(
        eq(dmMessages.conversationId, conversation.id),
        gt(dmMessages.id, conversation.visibleFromId),
        before === undefined ? undefined : lt(dmMessages.id, BigInt(before)),
      ),
    )
    .orderBy(desc(dmMessages.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const oldest = page[page.length - 1];
  return {
    messages: await withCalls(db, page.map(toDmMessage)),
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

/** Stores a subtitle card as a message (ADR-0030). Idempotent by sender and clientId. */
export async function sendSubtitles(
  db: Database,
  conversationId: string,
  senderId: string,
  card: SubtitleCard,
  clientId: string,
): Promise<SendResult> {
  const preview = subtitlePreview(card.lines.length);
  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(dmMessages)
      .values({
        conversationId,
        senderId,
        kind: 'subtitle',
        body: preview,
        subtitle: card,
        clientId,
      })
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
    const stored = existing?.kind === 'subtitle' ? parseCard(existing.subtitle) : null;
    if (
      !existing ||
      existing.conversationId !== conversationId ||
      !stored ||
      JSON.stringify(stored) !== JSON.stringify(card)
    ) {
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

/**
 * The conversation's live call, if any: its newest invitation whose room is open and is either
 * still ringing (younger than CALL_RING_SECONDS, not answered) or answered and not ended.
 */
export async function findLiveCall(
  db: Database,
  conversationId: string,
  now: Date = new Date(),
): Promise<DmMessage | null> {
  const since = new Date(now.getTime() - CALL_RING_SECONDS * 1000);
  const rows = await db
    .select({ message: dmMessages, room: rooms })
    .from(dmMessages)
    .innerJoin(rooms, eq(rooms.code, dmMessages.roomCode))
    .where(and(eq(dmMessages.conversationId, conversationId), eq(dmMessages.kind, 'call_invite')))
    .orderBy(desc(dmMessages.id))
    .limit(1);
  const row = rows[0];
  if (!row || !isOpen(row.room, now)) return null;
  const { room, message } = row;
  const ringing = room.answeredAt === null && message.createdAt.getTime() > since.getTime();
  const ongoing = room.answeredAt !== null && room.callEndedAt === null;
  return ringing || ongoing ? toDmMessage(message) : null;
}

/** A room must have at least this long left to be reused for a new call. */
export const ROOM_REUSE_MARGIN_MS = 5 * 60 * 1000;

/**
 * The newest room started from this conversation that can host another call: open, not locked,
 * with more than ROOM_REUSE_MARGIN_MS left. Only the newest room is considered.
 */
export async function findReusableRoom(
  db: Database,
  conversationId: string,
  now: Date = new Date(),
): Promise<typeof rooms.$inferSelect | null> {
  const [room] = await db
    .select()
    .from(rooms)
    .where(and(eq(rooms.originConversationId, conversationId), isNull(rooms.endedAt)))
    .orderBy(desc(rooms.createdAt), desc(rooms.id))
    .limit(1);
  if (!room || room.locked) return null;
  if (room.expiresAt.getTime() <= now.getTime() + ROOM_REUSE_MARGIN_MS) return null;
  return room;
}

/** A new call starts in an existing room: no answer, no end yet; syncing apps refresh cards. */
export async function resetCallState(db: Database, roomId: string): Promise<void> {
  await db
    .update(rooms)
    .set({ answeredAt: null, callEndedAt: null, callRev: sql`nextval('rooms_call_rev_seq')` })
    .where(eq(rooms.id, roomId));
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
    .innerJoin(
      dmMembers,
      and(eq(dmMembers.conversationId, dmMessages.conversationId), eq(dmMembers.userId, userId)),
    )
    .innerJoin(dmConversations, eq(dmConversations.id, dmMessages.conversationId))
    .leftJoin(rooms, eq(rooms.id, dmConversations.roomId))
    .where(
      and(
        gt(dmMessages.id, BigInt(after)),
        gt(dmMessages.id, dmMembers.visibleFromId),
        conversationOpen,
      ),
    )
    .orderBy(asc(dmMessages.id))
    .limit(DM_SYNC_MAX_MESSAGES + 1);
  const messages = await withCalls(
    db,
    rows.slice(0, DM_SYNC_MAX_MESSAGES).map((row) => toDmMessage(row.message)),
  );
  return { messages, hasMore: rows.length > DM_SYNC_MAX_MESSAGES };
}

const CALL_UPDATES_MAX = 100;

/** The highest call revision now; a first sync starts from here. */
export async function currentCallCursor(db: Database): Promise<string> {
  const [row] = await db
    .select({ value: sql<string>`coalesce(max(${rooms.callRev}), 0)::text` })
    .from(rooms);
  return row?.value ?? '0';
}

/** Call cards in the account's conversations whose room outcome changed after `callAfter`. */
export async function callUpdatesAfter(
  db: Database,
  userId: string,
  callAfter: string,
): Promise<{ updates: Array<{ messageId: string; call: CallOutcome }>; cursor: string }> {
  const rows = await db
    .select({ message: dmMessages, callRev: rooms.callRev })
    .from(dmMessages)
    .innerJoin(
      dmMembers,
      and(eq(dmMembers.conversationId, dmMessages.conversationId), eq(dmMembers.userId, userId)),
    )
    .innerJoin(rooms, eq(rooms.code, dmMessages.roomCode))
    .where(
      and(
        eq(dmMessages.kind, 'call_invite'),
        gt(rooms.callRev, BigInt(callAfter)),
        gt(dmMessages.id, dmMembers.visibleFromId),
      ),
    )
    .orderBy(asc(rooms.callRev), asc(dmMessages.id))
    .limit(CALL_UPDATES_MAX);
  if (rows.length === 0) return { updates: [], cursor: callAfter };
  const withCall = await withCalls(
    db,
    rows.map((row) => toDmMessage(row.message)),
  );
  const updates = withCall.flatMap((message) =>
    message.call ? [{ messageId: message.id, call: message.call }] : [],
  );
  const lastRev = rows[rows.length - 1]?.callRev ?? BigInt(callAfter);
  return { updates, cursor: lastRev.toString() };
}

/** Remembers that the person's app has every message up to this id. Never goes back. */
export async function markDelivered(db: Database, userId: string, messageId: string) {
  // Nobody can have a message that does not exist yet.
  const newest = sql`(select coalesce(max(${dmMessages.id}), 0) from ${dmMessages})`;
  const value = sql`least(${messageId}::bigint, ${newest})`;
  await db
    .insert(dmProfiles)
    .values({ userId, deliveredId: value })
    .onConflictDoUpdate({
      target: dmProfiles.userId,
      set: { deliveredId: sql`greatest(${dmProfiles.deliveredId}, ${value})` },
    });
}

/**
 * How far the others in each open chat of this person have got. In a room chat it is the one who
 * is furthest behind; what somebody cannot see (from before they joined) does not count.
 */
export async function receiptsFor(db: Database, userId: string): Promise<Receipt[]> {
  const other = alias(dmMembers, 'other_member');
  const read = sql`greatest(coalesce(${dmReads.lastReadId}, 0), ${other.visibleFromId})`;
  // Only up to the newest message here: a higher number would tell about their other chats.
  const newest = sql`coalesce((select max(${dmMessages.id}) from ${dmMessages} where ${dmMessages.conversationId} = ${dmConversations.id}), 0)`;
  const delivered = sql`least(coalesce(${dmProfiles.deliveredId}, 0), ${newest})`;
  const rows = await db
    .select({
      conversationId: dmConversations.id,
      readId: sql<string>`min(${read})::text`,
      deliveredId: sql<string>`min(greatest(${read}, ${delivered}))::text`,
    })
    .from(dmMembers)
    .innerJoin(dmConversations, eq(dmConversations.id, dmMembers.conversationId))
    .leftJoin(rooms, eq(rooms.id, dmConversations.roomId))
    .innerJoin(
      other,
      and(eq(other.conversationId, dmMembers.conversationId), ne(other.userId, userId)),
    )
    .leftJoin(
      dmReads,
      and(eq(dmReads.conversationId, other.conversationId), eq(dmReads.userId, other.userId)),
    )
    .leftJoin(dmProfiles, eq(dmProfiles.userId, other.userId))
    .where(and(eq(dmMembers.userId, userId), conversationOpen))
    .groupBy(dmConversations.id)
    .orderBy(sql`${dmConversations.lastMessageAt} desc nulls last`, asc(dmConversations.id))
    .limit(DM_CONVERSATIONS_MAX);
  return rows;
}

/**
 * Which of `candidates` share an open chat (direct or room) with this person. Opening a direct chat
 * takes no action by the other side, so it does not count until they wrote or read something there.
 */
export async function openChatPeople(
  db: Database,
  userId: string,
  candidates: string[],
): Promise<string[]> {
  const others = candidates.filter((id) => id !== userId);
  if (others.length === 0) return [];
  const other = alias(dmMembers, 'other_member');
  const rows = await db
    .selectDistinct({ id: other.userId })
    .from(dmMembers)
    .innerJoin(dmConversations, eq(dmConversations.id, dmMembers.conversationId))
    .leftJoin(rooms, eq(rooms.id, dmConversations.roomId))
    .innerJoin(other, eq(other.conversationId, dmMembers.conversationId))
    .where(
      and(
        eq(dmMembers.userId, userId),
        conversationOpen,
        inArray(other.userId, others),
        sql`(${dmConversations.kind} = 'room'
          or exists (select 1 from ${dmReads} where ${dmReads.conversationId} = ${other.conversationId} and ${dmReads.userId} = ${other.userId} and ${dmReads.lastReadId} > 0)
          or exists (select 1 from ${dmMessages} where ${dmMessages.conversationId} = ${other.conversationId} and ${dmMessages.senderId} = ${other.userId}))`,
      ),
    )
    .limit(DM_ONLINE_MAX);
  return rows.map((row) => row.id);
}

/** Ids of the account's room chats whose room is still open. */
export async function openRoomConversationIds(db: Database, userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: dmConversations.id })
    .from(dmMembers)
    .innerJoin(dmConversations, eq(dmConversations.id, dmMembers.conversationId))
    .innerJoin(rooms, eq(rooms.id, dmConversations.roomId))
    .where(
      and(
        eq(dmMembers.userId, userId),
        eq(dmConversations.kind, 'room'),
        sql`${rooms.endedAt} is null and ${rooms.expiresAt} > now()`,
      ),
    );
  return rows.map((row) => row.id);
}

export type DeleteResult =
  { kind: 'ok'; message: DmMessage } | { kind: 'not_found' } | { kind: 'forbidden' };

/**
 * Deletes one message for everyone: the row stays as a tombstone (body and subtitle cleared, kind
 * kept) and gets a new delete revision so syncing apps learn about it. Only the sender may, and
 * only text and subtitle messages. Deleting again returns the same tombstone.
 */
export async function deleteMessage(
  db: Database,
  conversation: { id: string; visibleFromId: bigint },
  messageId: string,
  userId: string,
): Promise<DeleteResult> {
  const id = BigInt(messageId);
  const [row] = await db
    .select()
    .from(dmMessages)
    .where(
      and(
        eq(dmMessages.id, id),
        eq(dmMessages.conversationId, conversation.id),
        gt(dmMessages.id, conversation.visibleFromId),
      ),
    )
    .limit(1);
  if (!row) return { kind: 'not_found' };
  if (row.senderId !== userId || row.kind === 'call_invite') return { kind: 'forbidden' };
  if (row.deletedAt) return { kind: 'ok', message: toDmMessage(row) };
  const [updated] = await db
    .update(dmMessages)
    .set({
      body: null,
      subtitle: null,
      deletedAt: sql`now()`,
      deletedRev: sql`nextval('dm_messages_deleted_rev_seq')`,
    })
    .where(and(eq(dmMessages.id, id), isNull(dmMessages.deletedAt)))
    .returning();
  if (updated) return { kind: 'ok', message: toDmMessage(updated) };
  // Lost a race with a second delete: the row is a tombstone now.
  const [again] = await db.select().from(dmMessages).where(eq(dmMessages.id, id)).limit(1);
  return again ? { kind: 'ok', message: toDmMessage(again) } : { kind: 'not_found' };
}

/** The highest delete revision now; a first sync starts from here (older pages come as tombstones). */
export async function currentDeletedCursor(db: Database): Promise<string> {
  const [row] = await db
    .select({ value: sql<string>`coalesce(max(${dmMessages.deletedRev}), 0)::text` })
    .from(dmMessages);
  return row?.value ?? '0';
}

/** Tombstones in the account's conversations deleted after `deletedAfter`, oldest delete first. */
export async function deletedAfter(
  db: Database,
  userId: string,
  after: string,
): Promise<{ messages: DmMessage[]; cursor: string }> {
  const rows = await db
    .select({ message: dmMessages })
    .from(dmMessages)
    .innerJoin(
      dmMembers,
      and(eq(dmMembers.conversationId, dmMessages.conversationId), eq(dmMembers.userId, userId)),
    )
    .innerJoin(dmConversations, eq(dmConversations.id, dmMessages.conversationId))
    .leftJoin(rooms, eq(rooms.id, dmConversations.roomId))
    .where(
      and(
        gt(dmMessages.deletedRev, BigInt(after)),
        gt(dmMessages.id, dmMembers.visibleFromId),
        conversationOpen,
      ),
    )
    .orderBy(asc(dmMessages.deletedRev))
    .limit(DM_SYNC_MAX_MESSAGES);
  const last = rows[rows.length - 1]?.message.deletedRev;
  return {
    messages: rows.map((row) => toDmMessage(row.message)),
    cursor: last?.toString() ?? after,
  };
}
