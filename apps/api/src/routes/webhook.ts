import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { TrackSource, WebhookReceiver } from 'livekit-server-sdk';
import {
  ROOM_EMPTY_GRACE_SECONDS,
  ROOM_LIFETIME_SECONDS,
  roomCodeSchema,
} from '@hostbridge/shared';
import { audit } from '../audit';
import type { AppConfig } from '../config';
import type { Database } from '../db/client';
import { roomParticipants, rooms } from '../db/schema';
import {
  accountIdOf,
  addToRoomChat,
  endCall,
  recordConnected,
  updateAnswered,
} from '../messaging/call-state';
import { closeRoomChats } from '../messaging/retention';
import type { LiveKitGateway } from '../livekit-gateway';
import type { Logger } from '../logger';
import { findRoomByCode, isBlocked, isOpen } from '../rooms';
import { recordMeetingStart } from '../meeting-start';
import { enforceShareLimit, withPermissionsLock } from '../screen-share-limit';
import { errorBody } from './errors';

const MAX_BODY_BYTES = 64 * 1024;
const ENFORCE_RETRY_DELAYS_MS = [200, 800];

/** Enforces the share limit; a failure is retried and logged, never lost silently. */
async function enforceWithRetry(
  deps: { db: Database; logger: Logger; livekit: LiveKitGateway },
  room: { id: string; code: string },
  triggeredBy: string | undefined,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await enforceShareLimit(deps, room, triggeredBy);
      return;
    } catch (error) {
      const delay = ENFORCE_RETRY_DELAYS_MS[attempt];
      deps.logger.error(
        { roomId: room.id, attempt, err: error instanceof Error ? error.message : 'unknown' },
        'share limit enforcement failed',
      );
      if (delay === undefined) return;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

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

  /** Call bookkeeping must never break the checks that matter more (removal, share limit). */
  async function trackJoin(roomId: string, identity: string): Promise<void> {
    try {
      await recordConnected(db, roomId, identity);
      await updateAnswered(db, roomId);
      const userId = accountIdOf(identity);
      if (userId) await addToRoomChat(db, roomId, userId);
    } catch (error) {
      logger.error(
        { roomId, err: error instanceof Error ? error.message : 'unknown' },
        'recording the call join failed',
      );
    }
  }

  async function endCallSafely(roomId: string): Promise<void> {
    try {
      await endCall(db, roomId);
    } catch (error) {
      logger.error(
        { roomId, err: error instanceof Error ? error.message : 'unknown' },
        'recording the call end failed',
      );
    }
  }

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
        logger.warn('rejected a webhook with an invalid signature');
        return c.json(errorBody('unauthorized', 'Invalid signature.'), 401);
      }

      const code = roomCodeSchema.safeParse(event.room?.name);
      const identity = event.participant?.identity;
      logger.debug(
        {
          event: event.event,
          known: code.success,
          source: event.track?.source,
          participants: event.room?.numParticipants,
        },
        'livekit webhook',
      );
      if (!code.success) return c.body(null, 204); // not one of our rooms
      const room = await findRoomByCode(db, code.data);
      if (!room) {
        logger.warn({ event: event.event }, 'webhook for a room that does not exist');
        if (identity) await livekit.removeParticipant(code.data, identity);
        return c.body(null, 204);
      }

      if (event.event === 'participant_joined' && identity) {
        if (!isOpen(room)) {
          logger.info({ roomId: room.id }, 'removed a participant from an ended room');
          await livekit.removeParticipant(room.code, identity);
          await livekit.deleteRoom(room.code);
        } else if (await isBlocked(db, room.id, identity)) {
          await livekit.removeParticipant(room.code, identity);
          logger.info({ roomId: room.id }, 'removed a blocked participant on re-join');
        } else {
          // Someone is in again: undo a shrink caused by a late participant_left, then make sure
          // the share permission they were given still matches the real number of shares.
          await db
            .update(rooms)
            .set({
              expiresAt: sql`${rooms.createdAt} + make_interval(secs => ${ROOM_LIFETIME_SECONDS})`,
            })
            .where(
              and(eq(rooms.id, room.id), isNull(rooms.endedAt), gt(rooms.expiresAt, sql`now()`)),
            );
          await trackJoin(room.id, identity);
          await enforceWithRetry({ db, logger, livekit }, room, identity);
          // Someone who joins while the owner has the chat closed must not keep data rights
          // (their token may have been issued before the chat was closed).
          if (room.chatClosed && identity !== `user:${room.ownerId}`) {
            await withPermissionsLock(db, room.code, () =>
              livekit.setDataPublishPermission(room.code, identity, false),
            );
          }
          // The first person in sets who started the meeting, for everyone who joins later.
          const joinedAtMs = Number(event.participant?.joinedAtMs ?? 0n);
          const joinedAtS = Number(event.participant?.joinedAt ?? 0n);
          await recordMeetingStart(
            { db, logger, livekit },
            room,
            event.participant?.name ?? '',
            joinedAtMs > 0 ? joinedAtMs : joinedAtS > 0 ? joinedAtS * 1000 : Date.now(),
          ).catch((error: unknown) =>
            logger.error(
              { roomId: room.id, err: error instanceof Error ? error.message : 'unknown' },
              'recording the meeting start failed',
            ),
          );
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
        // Ask the server instead of trusting the event: a late event must not shrink a room
        // that someone has joined again.
        const empty = isOpen(room) && (await livekit.listParticipants(room.code)).length === 0;
        if (empty) await endCallSafely(room.id);
        if (empty) {
          // The last person left: the room expires soon, unless its 24 hours end first.
          await db
            .update(rooms)
            .set({
              expiresAt: sql`least(${rooms.expiresAt}, now() + make_interval(secs => ${ROOM_EMPTY_GRACE_SECONDS}))`,
            })
            .where(eq(rooms.id, room.id));
        }
        if (isOpen(room)) await enforceWithRetry({ db, logger, livekit }, room, identity);
      } else if (event.event === 'room_finished') {
        // The media room closed: the call is over; chats of rooms that are not open go.
        await db
          .update(roomParticipants)
          .set({ leftAt: sql`now()` })
          .where(and(eq(roomParticipants.roomId, room.id), isNull(roomParticipants.leftAt)));
        await endCallSafely(room.id);
        await closeRoomChats(db).catch((error: unknown) =>
          logger.error(
            { err: error instanceof Error ? error.message : 'unknown' },
            'closing room chats failed',
          ),
        );
      } else if (
        (event.event === 'track_published' || event.event === 'track_unpublished') &&
        event.track?.source === TrackSource.SCREEN_SHARE &&
        isOpen(room)
      ) {
        await enforceWithRetry({ db, logger, livekit }, room, identity);
      }
      return c.body(null, 204);
    },
  );

  return route;
}
