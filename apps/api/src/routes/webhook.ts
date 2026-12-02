import { and, eq, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { TrackSource, WebhookReceiver } from 'livekit-server-sdk';
import { ROOM_EMPTY_GRACE_SECONDS, roomCodeSchema } from '@hostbridge/shared';
import { audit } from '../audit';
import type { AppConfig } from '../config';
import type { Database } from '../db/client';
import { roomParticipants, rooms } from '../db/schema';
import type { LiveKitGateway } from '../livekit-gateway';
import type { Logger } from '../logger';
import { findRoomByCode, isBlocked, isOpen } from '../rooms';
import { enforceShareLimit } from '../screen-share-limit';
import { errorBody } from './errors';

const MAX_BODY_BYTES = 64 * 1024;

/**
 * POST /webhooks/livekit: events from the media server. The signature (an Authorization header
 * holding a token signed with the API secret and a hash of the exact body) is checked on the
 * raw body before anything is read from it.
 *
 * It enforces what tokens alone cannot: LiveKit cannot revoke a token, so someone removed by
 * the owner, or joining an ended room, is removed again as soon as they connect (D-09). It also
 * keeps screen shares at 3 per room (`enforceShareLimit`).
 */
export function webhookRoute(
  config: AppConfig,
  db: Database,
  logger: Logger,
  livekit: LiveKitGateway,
) {
  const route = new Hono();
  const receiver = new WebhookReceiver(config.livekit.apiKey, config.livekit.apiSecret);

  route.post(
    '/webhooks/livekit',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json(errorBody('payload_too_large', 'Request too large.'), 413),
    }),
    async (c) => {
      const raw = await c.req.text();
      let event;
      try {
        event = await receiver.receive(raw, c.req.header('authorization'));
      } catch {
        return c.json(errorBody('unauthorized', 'Invalid signature.'), 401);
      }

      const code = roomCodeSchema.safeParse(event.room?.name);
      const identity = event.participant?.identity;
      if (!code.success) return c.body(null, 204); // not one of our rooms
      const room = await findRoomByCode(db, code.data);
      if (!room) {
        if (identity) await livekit.removeParticipant(code.data, identity);
        return c.body(null, 204);
      }

      if (event.event === 'participant_joined' && identity) {
        if (!isOpen(room)) {
          await livekit.removeParticipant(room.code, identity);
          await livekit.deleteRoom(room.code);
        } else if (await isBlocked(db, room.id, identity)) {
          await livekit.removeParticipant(room.code, identity);
          logger.info({ roomId: room.id }, 'removed a blocked participant on re-join');
        }
      } else if (event.event === 'participant_left' && identity) {
        await db
          .update(roomParticipants)
          .set({ leftAt: sql`now()` })
          .where(
            and(
              eq(roomParticipants.roomId, room.id),
              eq(roomParticipants.identity, identity),
              isNull(roomParticipants.leftAt),
            ),
          );
        await audit(db, logger, { event: 'room_leave', actorIdentity: identity, roomId: room.id });
        if (event.room?.numParticipants === 0 && isOpen(room)) {
          // The last person left: the room expires soon, unless its 24 hours end first.
          await db
            .update(rooms)
            .set({
              expiresAt: sql`least(${rooms.expiresAt}, now() + make_interval(secs => ${ROOM_EMPTY_GRACE_SECONDS}))`,
            })
            .where(eq(rooms.id, room.id));
        }
        if (isOpen(room)) await enforceShareLimit({ db, logger, livekit }, room, identity);
      } else if (
        (event.event === 'track_published' || event.event === 'track_unpublished') &&
        event.track?.source === TrackSource.SCREEN_SHARE &&
        isOpen(room)
      ) {
        await enforceShareLimit({ db, logger, livekit }, room, identity);
      }
      return c.body(null, 204);
    },
  );

  return route;
}
