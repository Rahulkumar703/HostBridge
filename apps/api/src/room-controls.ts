import { mergeMeetingMetadata } from '@hostbridge/shared';
import { withRoomMetadata } from './meeting-start';
import { withPermissionsLock } from './screen-share-limit';
import type { Database } from './db/client';
import type { LiveKitGateway } from './livekit-gateway';
import type { Logger } from './logger';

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
