import { mergeMeetingMetadata } from '@hostbridge/shared';
import { readMediaRights, saveMediaRight } from './media-rights';
import { withRoomMetadata } from './meeting-start';
import { withPermissionsLock } from './screen-share-limit';
import type { Database } from './db/client';
import type { LiveKitGateway } from './livekit-gateway';
import type { Logger } from './logger';

/** Everyone in the room except the owner (or just the one person asked for, never the owner). */
async function targets(
  livekit: LiveKitGateway,
  room: { code: string; ownerId: string },
  identity: string | undefined,
): Promise<string[]> {
  const ownerIdentity = `user:${room.ownerId}`;
  if (identity !== undefined) return identity === ownerIdentity ? [] : [identity];
  return (await livekit.listParticipants(room.code))
    .map((person) => person.identity)
    .filter((id) => id !== ownerIdentity);
}

/** Allows or forbids the microphone of one person, or of everyone but the owner. */
export async function applyMicrophone(
  deps: { db: Database; livekit: LiveKitGateway },
  room: { id: string; code: string; ownerId: string },
  identity: string | undefined,
  allowed: boolean,
): Promise<void> {
  // Same lock as the camera, share limit and chat switch: each replaces the whole permission.
  await withPermissionsLock(deps.db, room.code, async () => {
    // Saved first: it also counts for people who join later or come back (ADR-0035).
    await saveMediaRight(deps.db, room, 'mic', identity, allowed);
    for (const id of await targets(deps.livekit, room, identity)) {
      await deps.livekit.setMicrophonePermission(room.code, id, allowed);
    }
  });
}

/** Allows or forbids the camera of one person, or of everyone but the owner. */
export async function applyCamera(
  deps: { db: Database; livekit: LiveKitGateway },
  room: { id: string; code: string; ownerId: string },
  identity: string | undefined,
  allowed: boolean,
): Promise<void> {
  // Same lock as the share limit and the chat switch: each replaces the whole permission.
  await withPermissionsLock(deps.db, room.code, async () => {
    await saveMediaRight(deps.db, room, 'camera', identity, allowed);
    for (const id of await targets(deps.livekit, room, identity)) {
      await deps.livekit.setCameraPermission(room.code, id, allowed);
    }
  });
}

/**
 * Someone joined: their microphone and camera rights are made to match what the owner saved. Their
 * token already says so, but it can be older than the owner's last change (ADR-0035).
 */
export async function applySavedMedia(
  deps: { db: Database; livekit: LiveKitGateway },
  room: { id: string; code: string; ownerId: string },
  identity: string,
): Promise<void> {
  if (identity === `user:${room.ownerId}`) return;
  await withPermissionsLock(deps.db, room.code, async () => {
    const rights = (await readMediaRights(deps.db, room))(identity);
    await deps.livekit.setMediaPermissions(room.code, identity, rights);
  });
}

/**
 * Closes or reopens the chat of a live room (ADR-0015): the room metadata tells every client, and
 * everyone but the owner gets (or gets back) the right to publish data. Other metadata and every
 * other permission (screen share) stay as they are. Safe to repeat. People who join later get the
 * right from their token (the database holds the flag).
 */
export async function applyChatClosed(
  deps: { db: Database; logger: Logger; livekit: LiveKitGateway },
  room: { id: string; code: string; ownerId: string },
  closed: boolean,
): Promise<void> {
  const ownerIdentity = `user:${room.ownerId}`;
  await withRoomMetadata(deps, room, (current) =>
    mergeMeetingMetadata(current, { chatClosed: closed, ownerIdentity }),
  );
  // Under the same lock as the share limit, so neither can undo the other's permission change.
  await withPermissionsLock(deps.db, room.code, async () => {
    for (const person of await deps.livekit.listParticipants(room.code)) {
      if (person.identity === ownerIdentity) continue;
      await deps.livekit.setDataPublishPermission(room.code, person.identity, !closed);
    }
  });
}
