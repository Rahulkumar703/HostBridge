import { and, eq, sql } from 'drizzle-orm';
import type { Database } from './db/client';
import { roomParticipants, rooms } from './db/schema';

/** What the owner lets one person publish. */
export interface MediaRights {
  mic: boolean;
  camera: boolean;
}

export type MediaKind = keyof MediaRights;

type RoomRow = { id: string; ownerId: string };

/**
 * Remembers the owner's choice, so it still holds after people leave and come back (ADR-0035).
 * For everyone: the room's switch, and the choices for single people start over. For one person:
 * a choice that wins over the room's switch.
 */
export async function saveMediaRight(
  db: Database,
  room: RoomRow,
  kind: MediaKind,
  identity: string | undefined,
  allowed: boolean,
): Promise<void> {
  const person = (value: boolean | null) =>
    kind === 'mic' ? { micAllowed: value } : { cameraAllowed: value };
  if (identity !== undefined) {
    if (identity === `user:${room.ownerId}`) return; // the owner is never limited
    await db
      .update(roomParticipants)
      .set(person(allowed))
      .where(and(eq(roomParticipants.roomId, room.id), eq(roomParticipants.identity, identity)));
    return;
  }
  await db.transaction(async (tx) => {
    await tx
      .update(rooms)
      .set(kind === 'mic' ? { micsOff: !allowed } : { camerasOff: !allowed })
      .where(eq(rooms.id, room.id));
    await tx.update(roomParticipants).set(person(null)).where(eq(roomParticipants.roomId, room.id));
  });
}

/**
 * The saved rights of the people of a room. The room's switches are read again here, because the
 * caller's copy of the room can be older than the owner's last change.
 */
export async function readMediaRights(
  db: Database,
  room: RoomRow,
): Promise<(identity: string) => MediaRights> {
  const [current] = await db
    .select({ micsOff: rooms.micsOff, camerasOff: rooms.camerasOff })
    .from(rooms)
    .where(eq(rooms.id, room.id));
  // One row per join; a choice is written to all rows of the person, later joins have none (null).
  const people = await db
    .select({
      identity: roomParticipants.identity,
      mic: sql<boolean | null>`bool_or(${roomParticipants.micAllowed})`,
      camera: sql<boolean | null>`bool_or(${roomParticipants.cameraAllowed})`,
    })
    .from(roomParticipants)
    .where(eq(roomParticipants.roomId, room.id))
    .groupBy(roomParticipants.identity);
  const chosen = new Map(people.map((person) => [person.identity, person]));
  return (identity) => {
    if (identity === `user:${room.ownerId}`) return { mic: true, camera: true };
    const own = chosen.get(identity);
    return {
      mic: own?.mic ?? !current?.micsOff,
      camera: own?.camera ?? !current?.camerasOff,
    };
  };
}
