import { and, asc, eq, inArray } from 'drizzle-orm';
import type { CallOutcome, DmMessage } from '@hostbridge/shared';
import type { Database } from '../db/client';
import { dmMessages, roomParticipants, rooms } from '../db/schema';

export interface OutcomeRoom {
  id: string;
  answeredAt: Date | null;
  callEndedAt: Date | null;
  endedAt: Date | null;
  expiresAt: Date;
}

export interface OutcomeParticipant {
  identity: string;
  joinedAt: Date;
  leftAt: Date | null;
}

/** When the room closed (ended or expired), or null while it is still open. */
export function roomClosedAt(room: OutcomeRoom, now: Date): Date | null {
  if (room.endedAt) return room.endedAt < room.expiresAt ? room.endedAt : room.expiresAt;
  return room.expiresAt.getTime() <= now.getTime() ? room.expiresAt : null;
}

/**
 * Fallback when the "joined" webhook was lost: the earliest moment two different identities
 * overlapped, judged from join and leave times (a missing leave time runs to `closedAt`).
 */
export function fallbackAnsweredAt(
  participants: readonly OutcomeParticipant[],
  closedAt: Date,
): Date | null {
  let best: Date | null = null;
  for (let i = 0; i < participants.length; i++) {
    for (let j = i + 1; j < participants.length; j++) {
      const a = participants[i];
      const b = participants[j];
      if (!a || !b || a.identity === b.identity) continue;
      const start = a.joinedAt > b.joinedAt ? a.joinedAt : b.joinedAt;
      const aEnd = a.leftAt ?? closedAt;
      const bEnd = b.leftAt ?? closedAt;
      const end = aEnd < bEnd ? aEnd : bEnd;
      if (start < end && (best === null || start < best)) best = start;
    }
  }
  return best;
}

/**
 * The outcome of a call as shown on its call card. Uses what the webhooks recorded and, when a
 * webhook was lost and the room is closed, falls back to participant rows
 * (`coalesce(max(left_at), least(ended_at, expires_at))` for the end time, ADR-0028).
 */
export function computeCallOutcome(
  room: OutcomeRoom,
  participants: readonly OutcomeParticipant[],
  now: Date = new Date(),
): CallOutcome {
  const closedAt = roomClosedAt(room, now);
  const answeredAt =
    room.answeredAt ?? (closedAt ? fallbackAnsweredAt(participants, closedAt) : null);
  if (!answeredAt) return { answeredAt: null, endedAt: null, durationSeconds: null };

  let endedAt = room.callEndedAt;
  if (!endedAt && closedAt) {
    let latest: Date | null = null;
    for (const p of participants) {
      if (p.leftAt && (latest === null || p.leftAt > latest)) latest = p.leftAt;
    }
    endedAt = latest ?? closedAt;
  }
  if (!endedAt)
    return { answeredAt: answeredAt.toISOString(), endedAt: null, durationSeconds: null };
  if (endedAt < answeredAt) endedAt = answeredAt;
  return {
    answeredAt: answeredAt.toISOString(),
    endedAt: endedAt.toISOString(),
    durationSeconds: Math.floor((endedAt.getTime() - answeredAt.getTime()) / 1000),
  };
}

/**
 * The outcome of an earlier call in a room that hosted later calls too (a chat reuses its room).
 * The room row only holds the newest call, so this one is derived from participant rows inside
 * its own window [start, end): each participant's stay is clipped to the window.
 */
export function computeWindowOutcome(
  participants: readonly OutcomeParticipant[],
  start: Date,
  end: Date,
): CallOutcome {
  const clipped: OutcomeParticipant[] = [];
  for (const p of participants) {
    const from = p.joinedAt > start ? p.joinedAt : start;
    const to = p.leftAt && p.leftAt < end ? p.leftAt : end;
    if (from < to) clipped.push({ identity: p.identity, joinedAt: from, leftAt: to });
  }
  const closed = { id: '', answeredAt: null, callEndedAt: null, endedAt: end, expiresAt: end };
  return computeCallOutcome(closed, clipped, end);
}

/** Adds `call` to call-invite messages (reads their rooms; participants only for lost events). */
export async function withCalls<T extends DmMessage>(
  db: Database,
  messages: readonly T[],
  now: Date = new Date(),
): Promise<T[]> {
  const codes = [
    ...new Set(
      messages.flatMap((m) => (m.kind === 'call_invite' && m.roomCode ? [m.roomCode] : [])),
    ),
  ];
  if (codes.length === 0) return [...messages];
  const roomRows = await db.select().from(rooms).where(inArray(rooms.code, codes));
  // Invitations per room, oldest first: every one but the newest is an earlier call in that room.
  const invites = await db
    .select({ id: dmMessages.id, roomCode: dmMessages.roomCode, createdAt: dmMessages.createdAt })
    .from(dmMessages)
    .where(and(eq(dmMessages.kind, 'call_invite'), inArray(dmMessages.roomCode, codes)))
    .orderBy(asc(dmMessages.id));
  const windowEnd = new Map<string, Date>();
  for (let i = 0; i + 1 < invites.length; i += 1) {
    const cur = invites[i];
    const next = invites[i + 1];
    if (cur && next && cur.roomCode === next.roomCode)
      windowEnd.set(cur.id.toString(), next.createdAt);
  }
  const earlier = new Set(
    messages.filter((m) => windowEnd.has(m.id)).flatMap((m) => (m.roomCode ? [m.roomCode] : [])),
  );
  const byCode = new Map(roomRows.map((room) => [room.code, room]));
  const needFallback = roomRows.filter((room) => {
    if (earlier.has(room.code)) return true;
    const closed = roomClosedAt(room, now);
    return closed !== null && (room.answeredAt === null || room.callEndedAt === null);
  });
  const participantsByRoom = new Map<string, OutcomeParticipant[]>();
  if (needFallback.length > 0) {
    const rows = await db
      .select({
        roomId: roomParticipants.roomId,
        identity: roomParticipants.identity,
        joinedAt: roomParticipants.joinedAt,
        leftAt: roomParticipants.leftAt,
      })
      .from(roomParticipants)
      .where(
        and(
          inArray(
            roomParticipants.roomId,
            needFallback.map((room) => room.id),
          ),
        ),
      );
    for (const row of rows) {
      const list = participantsByRoom.get(row.roomId) ?? [];
      list.push(row);
      participantsByRoom.set(row.roomId, list);
    }
  }
  return messages.map((message) => {
    if (message.kind !== 'call_invite' || !message.roomCode) return message;
    const room = byCode.get(message.roomCode);
    if (!room)
      return { ...message, call: { answeredAt: null, endedAt: null, durationSeconds: null } };
    const end = windowEnd.get(message.id);
    if (end) {
      return {
        ...message,
        call: computeWindowOutcome(
          participantsByRoom.get(room.id) ?? [],
          new Date(message.createdAt),
          end,
        ),
      };
    }
    return {
      ...message,
      call: computeCallOutcome(room, participantsByRoom.get(room.id) ?? [], now),
    };
  });
}
