import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { AccessToken, TrackSource } from 'livekit-server-sdk';
import {
  cameraRequestSchema,
  microphoneRequestSchema,
  chatClosedRequestSchema,
  createRoomResponseSchema,
  lockRoomRequestSchema,
  myRoomsResponseSchema,
  participantsResponseSchema,
  removeParticipantRequestSchema,
  ROOM_MAX_PARTICIPANTS,
  ROOM_MAX_SHARERS,
  roomCodeSchema,
  TOKEN_TTL_SECONDS,
  tokenRequestSchema,
  tokenResponseSchema,
} from '@hostbridge/shared';
import { audit } from '../audit';
import { requireAuth, type AuthVariables } from '../auth/middleware';
import { findUser } from '../auth/service';
import { verifyAccessToken } from '../auth/tokens';
import { clientAddress } from '../client-address';
import type { AppConfig } from '../config';
import type { Database } from '../db/client';
import { roomParticipants, rooms } from '../db/schema';
import { endCall, accountIdOf, removeFromRoomChat } from '../messaging/call-state';
import { closeRoomChats } from '../messaging/retention';
import { saveRoom } from '../messaging/saved-rooms';
import type { LiveKitGateway } from '../livekit-gateway';
import type { Logger } from '../logger';
import { applyCamera, applyChatClosed, applyMicrophone } from '../room-controls';
import { rateLimit, type RateRule } from '../rate-limit';
import { publishGrant } from '../livekit-gateway';
import { readMediaRights } from '../media-rights';
import {
  createRoom,
  findRoomByCode,
  isBlocked,
  isOpen,
  newGuestIdentity,
  recordJoin,
} from '../rooms';
import { errorBody } from './errors';

const MAX_BODY_BYTES = 1024;

const CREATE_PER_ADDRESS: RateRule = { name: 'room-create-ip', limit: 30, windowSeconds: 3600 };
const TOKEN_PER_ADDRESS: RateRule = { name: 'room-token-ip', limit: 60, windowSeconds: 600 };
const OWNER_PER_ADDRESS: RateRule = { name: 'room-owner-ip', limit: 120, windowSeconds: 600 };

export const ROOM_RATE_RULES = { CREATE_PER_ADDRESS, TOKEN_PER_ADDRESS, OWNER_PER_ADDRESS };

const limitBody = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  // Counts the bytes actually read, so a chunked request without a Content-Length header
  // cannot make the server buffer a large body.
  onError: (c) => c.json(errorBody('payload_too_large', 'Request too large.'), 413),
});

const notFound = () => errorBody('not_found', 'Room not available.');

async function readJson(c: { req: { text: () => Promise<string> } }): Promise<unknown> {
  try {
    return JSON.parse(await c.req.text());
  } catch {
    return undefined;
  }
}

/** Rooms: create, join (token), and the owner's controls. Authorization is checked here. */
export function roomsRoute(
  config: AppConfig,
  db: Database,
  logger: Logger,
  livekit: LiveKitGateway,
) {
  const route = new Hono<{ Variables: AuthVariables }>();
  const proxy = config.trustedProxyHeader;
  const auth = requireAuth(config.jwtSecret);

  /** GET /rooms: the signed-in account's own open rooms, newest first. */
  route.get(
    '/rooms',
    rateLimit(db, proxy, { rule: OWNER_PER_ADDRESS, by: 'address' }),
    auth,
    async (c) => {
      const mine = await db
        .select({ code: rooms.code, expiresAt: rooms.expiresAt, createdAt: rooms.createdAt })
        .from(rooms)
        .where(
          and(
            eq(rooms.ownerId, c.get('userId')),
            isNull(rooms.endedAt),
            gt(rooms.expiresAt, sql`now()`),
          ),
        )
        .orderBy(desc(rooms.createdAt))
        .limit(50);
      c.header('Cache-Control', 'no-store');
      return c.json(
        myRoomsResponseSchema.parse(
          mine.map((room) => ({
            code: room.code,
            expiresAt: room.expiresAt.toISOString(),
            createdAt: room.createdAt.toISOString(),
          })),
        ),
      );
    },
  );

  route.post(
    '/rooms',
    rateLimit(db, proxy, { rule: CREATE_PER_ADDRESS, by: 'address' }),
    auth,
    async (c) => {
      const userId = c.get('userId');
      const result = await createRoom(db, userId, config.limits);
      if (result.kind !== 'ok') {
        return c.json(errorBody(result.kind, 'Room limit reached. End a room and try again.'), 403);
      }
      const { room } = result;
      try {
        await livekit.createRoom(room.code);
      } catch (error) {
        // Do not leave a room that the media server does not know about.
        await db.update(rooms).set({ endedAt: new Date() }).where(eq(rooms.id, room.id));
        throw error;
      }
      await audit(db, logger, {
        event: 'room_create',
        actorIdentity: `user:${userId}`,
        roomId: room.id,
        address: clientAddress(c, proxy),
      });
      c.header('Cache-Control', 'no-store');
      return c.json(
        createRoomResponseSchema.parse({
          code: room.code,
          expiresAt: room.expiresAt.toISOString(),
        }),
        201,
      );
    },
  );

  /**
   * POST /rooms/:code/token: a LiveKit token for an open, non-full room. With a valid access
   * token the person joins as their account (D-08: guests need no account and send a name).
   * 15 minutes, room-scoped, microphone and camera unless the owner turned them off (ADR-0035), plus screen share while fewer than the maximum share, data publishing (chat) unless the owner closed the chat (SEC-09, ADR-0015). A locked room refuses everyone but the owner and people already in it (ADR-0009).
   */
  route.post(
    '/rooms/:code/token',
    limitBody,
    rateLimit(db, proxy, { rule: TOKEN_PER_ADDRESS, by: 'address' }),
    async (c) => {
      const code = roomCodeSchema.safeParse(c.req.param('code'));
      if (!code.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);
      const request = tokenRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);

      // Signed in? An Authorization header that does not verify is refused, not ignored.
      let userId: string | null = null;
      const header = c.req.header('authorization');
      if (header !== undefined) {
        const match = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(header);
        userId = match?.[1] ? await verifyAccessToken(config.jwtSecret, match[1]) : null;
        if (!userId) return c.json(errorBody('unauthorized', 'Sign in required.'), 401);
      }
      let displayName = request.data.displayName;
      if (userId) {
        const user = await findUser(db, userId);
        if (!user) return c.json(errorBody('unauthorized', 'Sign in required.'), 401);
        displayName = user.displayName;
      }
      const identity = userId ? `user:${userId}` : newGuestIdentity();

      // Unknown, ended and expired rooms all look the same (no enumeration).
      const room = await findRoomByCode(db, code.data);
      if (!room || !isOpen(room)) return c.json(notFound(), 404);
      if (await isBlocked(db, room.id, identity)) {
        return c.json(errorBody('forbidden', 'You were removed from this room.'), 403);
      }

      // Re-creating the room is safe if it exists, and restores the participant limit if the
      // media server closed an empty room in the meantime.
      await livekit.createRoom(room.code);
      const present = await livekit.listParticipants(room.code);
      // A locked room only lets the owner in; people already in it keep their place (a quick
      // reconnect with a new token works). Checked before "full": a locked room says locked.
      const isOwner = userId !== null && userId === room.ownerId;
      const alreadyIn = present.some((participant) => participant.identity === identity);
      if (room.locked && !isOwner && !alreadyIn) {
        return c.json(errorBody('room_locked', 'This room is locked by the owner.'), 403);
      }
      if (present.length >= ROOM_MAX_PARTICIPANTS && !alreadyIn) {
        return c.json(errorBody('conflict', 'This room is full.'), 409);
      }

      // A person who joins while the room is full of shares may not start a fourth one.
      const sharingNow = (await livekit.listShareStates(room.code)).filter((s) => s.sharing);
      const shareAllowed = sharingNow.length < ROOM_MAX_SHARERS;

      const rights = (await readMediaRights(db, room))(identity);

      await recordJoin(db, { roomId: room.id, userId, identity, displayName });
      if (userId) await saveRoom(db, userId, room);
      await audit(db, logger, {
        event: 'room_join',
        actorIdentity: identity,
        roomId: room.id,
        address: clientAddress(c, proxy),
      });

      const token = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, {
        identity,
        name: displayName,
        ttl: TOKEN_TTL_SECONDS,
      });
      token.addGrant({
        roomJoin: true,
        room: room.code,
        canSubscribe: true,
        // In-call chat uses the data channel (ADR-0015); receivers validate and rate limit.
        // The owner can close the chat: then only the owner may publish data.
        canPublishData: isOwner || !room.chatClosed,
        // Microphone and camera as the owner left them, also in an earlier call (ADR-0035).
        ...publishGrant([
          ...(rights.mic ? [TrackSource.MICROPHONE] : []),
          ...(rights.camera ? [TrackSource.CAMERA] : []),
          // The computer sound that goes with a share: without it LiveKit refuses to publish it,
          // and the whole share fails after its video was already published.
          ...(shareAllowed ? [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] : []),
        ]),
      });
      c.header('Cache-Control', 'no-store');
      return c.json(
        tokenResponseSchema.parse({ token: await token.toJwt(), url: config.livekit.url }),
      );
    },
  );

  /** The room, only if it is open and belongs to the signed-in account. Else a generic 404. */
  async function ownedRoom(code: string, userId: string) {
    const parsed = roomCodeSchema.safeParse(code);
    if (!parsed.success) return null;
    const room = await findRoomByCode(db, parsed.data);
    if (!room || room.ownerId !== userId || !isOpen(room)) return null;
    return room;
  }

  route.get(
    '/rooms/:code/participants',
    rateLimit(db, proxy, { rule: OWNER_PER_ADDRESS, by: 'address' }),
    auth,
    async (c) => {
      const room = await ownedRoom(c.req.param('code'), c.get('userId'));
      if (!room) return c.json(notFound(), 404);
      const participants = await livekit.listParticipants(room.code);
      const rights = await readMediaRights(db, room);
      c.header('Cache-Control', 'no-store');
      return c.json(
        participantsResponseSchema.parse({
          participants: participants.map((person) => {
            const { mic, camera } = rights(person.identity);
            return { ...person, micOff: !mic, cameraOff: !camera };
          }),
          locked: room.locked,
          chatClosed: room.chatClosed,
          micsOff: room.micsOff,
          camerasOff: room.camerasOff,
        }),
      );
    },
  );

  route.post(
    '/rooms/:code/remove',
    limitBody,
    rateLimit(db, proxy, { rule: OWNER_PER_ADDRESS, by: 'address' }),
    auth,
    async (c) => {
      const userId = c.get('userId');
      const room = await ownedRoom(c.req.param('code'), userId);
      if (!room) return c.json(notFound(), 404);
      const request = removeParticipantRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);
      const { identity } = request.data;
      if (identity === `user:${userId}`) {
        return c.json(errorBody('invalid_request', 'You cannot remove yourself.'), 400);
      }

      // Block first, then kick, so a quick re-join is already refused.
      const now = new Date();
      const marked = await db
        .update(roomParticipants)
        .set({ removedAt: now })
        .where(and(eq(roomParticipants.roomId, room.id), eq(roomParticipants.identity, identity)))
        .returning({ id: roomParticipants.id });
      if (marked.length === 0) {
        // Not a known participant of this room: nothing to block (no guessing of identities).
        return c.json(notFound(), 404);
      }
      const removedUser = accountIdOf(identity);
      if (removedUser) await removeFromRoomChat(db, room.id, removedUser);
      await livekit.removeParticipant(room.code, identity);
      await audit(db, logger, {
        event: 'participant_remove',
        actorIdentity: `user:${userId}`,
        roomId: room.id,
        address: clientAddress(c, proxy),
      });
      return c.body(null, 204);
    },
  );

  /** POST /rooms/:code/lock: while locked only the owner can get a token (ADR-0009). */
  route.post(
    '/rooms/:code/lock',
    limitBody,
    rateLimit(db, proxy, { rule: OWNER_PER_ADDRESS, by: 'address' }),
    auth,
    async (c) => {
      const userId = c.get('userId');
      const room = await ownedRoom(c.req.param('code'), userId);
      if (!room) return c.json(notFound(), 404);
      const request = lockRoomRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);
      await db.update(rooms).set({ locked: request.data.locked }).where(eq(rooms.id, room.id));
      await audit(db, logger, {
        event: request.data.locked ? 'room_lock' : 'room_unlock',
        actorIdentity: `user:${userId}`,
        roomId: room.id,
        address: clientAddress(c, proxy),
      });
      return c.body(null, 204);
    },
  );

  /** POST /rooms/:code/chat: close or reopen the chat for everyone but the owner (ADR-0015). */
  route.post(
    '/rooms/:code/chat',
    limitBody,
    rateLimit(db, proxy, { rule: OWNER_PER_ADDRESS, by: 'address' }),
    auth,
    async (c) => {
      const userId = c.get('userId');
      const room = await ownedRoom(c.req.param('code'), userId);
      if (!room) return c.json(notFound(), 404);
      const request = chatClosedRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);
      const { closed } = request.data;
      // The database first (new tokens), then the people already in the call.
      await db.update(rooms).set({ chatClosed: closed }).where(eq(rooms.id, room.id));
      await applyChatClosed({ db, logger, livekit }, room, closed);
      await audit(db, logger, {
        event: closed ? 'room_chat_close' : 'room_chat_open',
        actorIdentity: `user:${userId}`,
        roomId: room.id,
        address: clientAddress(c, proxy),
      });
      return c.body(null, 204);
    },
  );

  /** POST /rooms/:code/microphone: owner allows or forbids microphones (one person or all). */
  route.post(
    '/rooms/:code/microphone',
    limitBody,
    rateLimit(db, proxy, { rule: OWNER_PER_ADDRESS, by: 'address' }),
    auth,
    async (c) => {
      const userId = c.get('userId');
      const room = await ownedRoom(c.req.param('code'), userId);
      if (!room) return c.json(notFound(), 404);
      const request = microphoneRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);
      await applyMicrophone({ db, livekit }, room, request.data.identity, request.data.allowed);
      await audit(db, logger, {
        event: request.data.allowed ? 'room_microphone_allow' : 'room_microphone_block',
        actorIdentity: `user:${userId}`,
        roomId: room.id,
        address: clientAddress(c, proxy),
      });
      return c.body(null, 204);
    },
  );

  /** POST /rooms/:code/camera: owner allows or forbids cameras (one person or everyone else). */
  route.post(
    '/rooms/:code/camera',
    limitBody,
    rateLimit(db, proxy, { rule: OWNER_PER_ADDRESS, by: 'address' }),
    auth,
    async (c) => {
      const userId = c.get('userId');
      const room = await ownedRoom(c.req.param('code'), userId);
      if (!room) return c.json(notFound(), 404);
      const request = cameraRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);
      await applyCamera({ db, livekit }, room, request.data.identity, request.data.allowed);
      await audit(db, logger, {
        event: request.data.allowed ? 'room_camera_allow' : 'room_camera_block',
        actorIdentity: `user:${userId}`,
        roomId: room.id,
        address: clientAddress(c, proxy),
      });
      return c.body(null, 204);
    },
  );

  route.post(
    '/rooms/:code/end',
    rateLimit(db, proxy, { rule: OWNER_PER_ADDRESS, by: 'address' }),
    auth,
    async (c) => {
      const userId = c.get('userId');
      const room = await ownedRoom(c.req.param('code'), userId);
      if (!room) return c.json(notFound(), 404);
      // Mark ended first (no new tokens), then close the media room.
      await db
        .update(rooms)
        .set({ endedAt: sql`now()` })
        .where(and(eq(rooms.id, room.id), isNull(rooms.endedAt)));
      await endCall(db, room.id);
      await closeRoomChats(db);
      await livekit.deleteRoom(room.code);
      await audit(db, logger, {
        event: 'room_end',
        actorIdentity: `user:${userId}`,
        roomId: room.id,
        address: clientAddress(c, proxy),
      });
      return c.body(null, 204);
    },
  );

  return route;
}
