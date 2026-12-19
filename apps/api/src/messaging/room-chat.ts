import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { inCallChatTarget, type DmMessage } from '@hostbridge/shared';
import type { Database } from '../db/client';
import { dmConversations, dmMembers, dmMessages, roomParticipants } from '../db/schema';
import type { LiveKitGateway } from '../livekit-gateway';
import { findRoomByCode, isBlocked, isOpen } from '../rooms';
import { sendMessage, toDmMessage } from './service';

export type RoomSendResult =
  | { kind: 'ok'; conversationId: string; message: DmMessage; created: boolean }
  | { kind: 'not_found' }
  | { kind: 'forbidden'; reason: 'removed' | 'not_in_call' | 'chat_closed' }
  | { kind: 'conflict' };

const USER_PREFIX = 'user:';

function userIdOf(identity: string): string | null {
  return identity.startsWith(USER_PREFIX) ? identity.slice(USER_PREFIX.length) : null;
}

/** Account ids that are connected now (by the recorded webhooks) or were at some point. */
async function accountsInRoom(
  db: Database,
  roomId: string,
): Promise<{ now: Set<string>; everConnected: Set<string> }> {
  const rows = await db
    .select({ userId: roomParticipants.userId, leftAt: roomParticipants.leftAt })
    .from(roomParticipants)
    .where(
      and(
        eq(roomParticipants.roomId, roomId),
        isNotNull(roomParticipants.userId),
        isNotNull(roomParticipants.connectedAt),
        isNull(roomParticipants.removedAt),
      ),
    );
  const now = new Set<string>();
  const everConnected = new Set<string>();
  for (const row of rows) {
    if (!row.userId) continue;
    everConnected.add(row.userId);
    if (row.leftAt === null) now.add(row.userId);
  }
  return { now, everConnected };
}

/**
 * Makes sure the room has its group chat, then returns its id. Created with insert .. on conflict
 * do nothing, so two first senders end up with one chat. Members at creation: everyone connected
 * (and the sender); they see everything (visible from 0). A member missing from an existing chat
 * (a lost "joined" event) sees messages from now on.
 */
export async function ensureRoomChat(
  db: Database,
  roomId: string,
  senderId: string,
  presentUserIds: ReadonlySet<string>,
): Promise<string> {
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(dmConversations)
      .values({ kind: 'room', roomId })
      .onConflictDoNothing({ target: dmConversations.roomId })
      .returning({ id: dmConversations.id });
    if (created) {
      const members = new Set([...presentUserIds, senderId]);
      await tx
        .insert(dmMembers)
        .values([...members].map((userId) => ({ conversationId: created.id, userId })))
        .onConflictDoNothing();
      return created.id;
    }
    const [existing] = await tx
      .select({ id: dmConversations.id })
      .from(dmConversations)
      .where(eq(dmConversations.roomId, roomId))
      .limit(1);
    if (!existing) throw new Error('room chat disappeared');
    await tx.execute(sql`insert into dm_members (conversation_id, user_id, visible_from_id)
      select ${existing.id}::uuid, ${senderId}::uuid, coalesce(max(id), 0)
      from dm_messages where conversation_id = ${existing.id}::uuid
      on conflict do nothing`);
    return existing.id;
  });
}

/**
 * An in-call message from an account (ADR-0028). The caller must be connected to an open room
 * and not removed; the owner may close the chat. Where it is stored follows `inCallChatTarget`.
 * Sending the same clientId again returns the stored message.
 */
export async function sendRoomMessage(
  db: Database,
  livekit: LiveKitGateway,
  input: { userId: string; roomCode: string; text: string; clientId: string },
): Promise<RoomSendResult> {
  const { userId, text, clientId } = input;
  const room = await findRoomByCode(db, input.roomCode);
  if (!room || !isOpen(room)) return { kind: 'not_found' };
  const identity = `${USER_PREFIX}${userId}`;
  if (await isBlocked(db, room.id, identity)) return { kind: 'forbidden', reason: 'removed' };

  const accounts = await accountsInRoom(db, room.id);
  const present = new Set(accounts.now);
  const everConnected = new Set(accounts.everConnected);
  if (!present.has(userId)) {
    // The "joined" webhook may be late or lost: ask the media server once.
    const live = await livekit.listParticipants(room.code);
    const liveIds = live.flatMap((p) => {
      const id = userIdOf(p.identity);
      return id ? [id] : [];
    });
    if (!liveIds.includes(userId)) return { kind: 'forbidden', reason: 'not_in_call' };
    for (const id of liveIds) {
      present.add(id);
      everConnected.add(id);
    }
  }
  if (room.chatClosed && room.ownerId !== userId) {
    return { kind: 'forbidden', reason: 'chat_closed' };
  }

  // Idempotent: a retry returns what was stored, wherever it went.
  const [existing] = await db
    .select()
    .from(dmMessages)
    .where(and(eq(dmMessages.senderId, userId), eq(dmMessages.clientId, clientId)))
    .limit(1);
  if (existing) {
    return existing.body === text
      ? {
          kind: 'ok',
          conversationId: existing.conversationId,
          message: toDmMessage(existing),
          created: false,
        }
      : { kind: 'conflict' };
  }

  const originId = room.originConversationId;
  const [chat] = await db
    .select({ id: dmConversations.id })
    .from(dmConversations)
    .where(eq(dmConversations.roomId, room.id))
    .limit(1);
  let senderIsOriginMember = false;
  if (originId) {
    const [member] = await db
      .select({ userId: dmMembers.userId })
      .from(dmMembers)
      .where(and(eq(dmMembers.conversationId, originId), eq(dmMembers.userId, userId)))
      .limit(1);
    senderIsOriginMember = member !== undefined;
  }
  const target = inCallChatTarget({
    originConversationId: originId,
    senderIsOriginMember,
    accountParticipantCount: everConnected.size,
    thirdJoined: everConnected.size >= 3,
    hasRoomChat: chat !== undefined,
  });

  const conversationId =
    target === 'origin-direct' && originId
      ? originId
      : await ensureRoomChat(db, room.id, userId, present);
  const sent = await sendMessage(db, conversationId, userId, text, clientId);
  if (sent.kind === 'conflict') return { kind: 'conflict' };
  return { kind: 'ok', conversationId, message: sent.message, created: sent.created };
}
