import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { roomParticipants, rooms } from '../db/schema';

/** The account id inside a LiveKit identity `user:<uuid>`, or null for guests. */
export function accountIdOf(identity: string): string | null {
  const match = /^user:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(
    identity,
  );
  return match?.[1] ?? null;
}

/** Marks the newest join row of this identity as connected (the media server confirmed it). */
export async function recordConnected(
  db: Database,
  roomId: string,
  identity: string,
): Promise<void> {
  const newest = db
    .select({ id: roomParticipants.id })
    .from(roomParticipants)
    .where(and(eq(roomParticipants.roomId, roomId), eq(roomParticipants.identity, identity)))
    .orderBy(desc(roomParticipants.joinedAt), desc(roomParticipants.id))
    .limit(1);
  await db
    .update(roomParticipants)
    .set({ connectedAt: sql`now()` })
    .where(sql`${roomParticipants.id} = (${newest})`);
}

/**
 * The call is answered when two or more distinct identities are connected at the same time. A
 * call that had ended and gets two people again is on again (`call_ended_at` cleared). Any change
 * bumps `call_rev` so syncing apps refresh the call card.
 */
export async function updateAnswered(db: Database, roomId: string): Promise<void> {
  await db
    .update(rooms)
    .set({
      answeredAt: sql`coalesce(${rooms.answeredAt}, now())`,
      callEndedAt: null,
      callRev: sql`nextval('rooms_call_rev_seq')`,
    })
    .where(
      and(
        eq(rooms.id, roomId),
        sql`(${rooms.answeredAt} is null or ${rooms.callEndedAt} is not null)`,
        sql`(select count(distinct ${roomParticipants.identity}) from ${roomParticipants}
          where ${roomParticipants.roomId} = ${roomId}::uuid
            and ${roomParticipants.connectedAt} is not null
            and ${roomParticipants.leftAt} is null
            and ${roomParticipants.removedAt} is null) >= 2`,
      ),
    );
}

/** Everyone left (or the room finished): an answered call that was still on has ended now. */
export async function endCall(db: Database, roomId: string): Promise<void> {
  await db
    .update(rooms)
    .set({ callEndedAt: sql`now()`, callRev: sql`nextval('rooms_call_rev_seq')` })
    .where(
      and(
        eq(rooms.id, roomId),
        sql`${rooms.answeredAt} is not null`,
        sql`${rooms.callEndedAt} is null`,
      ),
    );
}

/**
 * Adds an account that joins the call to the room chat if there is one. It sees messages from
 * now on (the newest message id at this moment); a returning member keeps their old position.
 */
export async function addToRoomChat(db: Database, roomId: string, userId: string): Promise<void> {
  await db.execute(sql`insert into dm_members (conversation_id, user_id, visible_from_id)
    select c.id, ${userId}::uuid, coalesce((select max(m.id) from dm_messages m where m.conversation_id = c.id), 0)
    from dm_conversations c where c.room_id = ${roomId}::uuid
    on conflict do nothing`);
}

/** The owner removed this person: they leave the room chat too. */
export async function removeFromRoomChat(
  db: Database,
  roomId: string,
  userId: string,
): Promise<void> {
  await db.execute(sql`delete from dm_members
    where user_id = ${userId}::uuid
      and conversation_id in (select id from dm_conversations where room_id = ${roomId}::uuid)`);
}
