import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import {
  anyConversationListResponseSchema,
  anyConversationSchema,
  dmProfileSchema,
  markReadRequestSchema,
  messagePageQuerySchema,
  messagePageResponseSchema,
  openConversationRequestSchema,
  recentRoomsResponseSchema,
  roomCodeSchema,
  roomMessageResponseSchema,
  sendMessageRequestSchema,
  sendRoomMessageRequestSchema,
  sendRoomSubtitlesRequestSchema,
  startCallRequestSchema,
  startCallResponseSchema,
  syncQuerySchema,
  syncResponseSchema,
  updateDmProfileRequestSchema,
  userSearchQuerySchema,
  userSearchResponseSchema,
  dmMessageSchema,
  dmMessageIdSchema,
} from '@hostbridge/shared';
import { audit } from '../audit';
import { requireAuth, type AuthVariables } from '../auth/middleware';
import { clientAddress } from '../client-address';
import type { AppConfig } from '../config';
import type { Database } from '../db/client';
import type { LiveKitGateway } from '../livekit-gateway';
import type { Logger } from '../logger';
import { errorBody } from '../routes/errors';
import { createRoom } from '../rooms';
import { DM_RATE_RULES, userRateLimit } from './rate';
import { withCalls } from './call-outcome';
import { createPresence } from './presence';
import { deleteRoomMessage, sendRoomMessage, sendRoomSubtitles } from './room-chat';
import { forgetSavedRoom, listSavedRooms } from './saved-rooms';
import {
  callUpdatesAfter,
  conversationSummaries,
  currentCallCursor,
  currentDeletedCursor,
  deleteMessage,
  deletedAfter,
  findMembership,
  findLiveCall,
  findReusableRoom,
  getDiscoverable,
  insertCallInvite,
  listMessages,
  markRead,
  messagesAfter,
  openChatPeople,
  openConversation,
  openRoomConversationIds,
  markDelivered,
  receiptsFor,
  searchUsers,
  sendMessage,
  sendSubtitles,
  setDiscoverable,
  resetCallState,
} from './service';

/** DM_TEXT_MAX characters of up to 3 bytes each (Hindi, for example), with room for line breaks. */
const MAX_BODY_BYTES = 8192;
/** Long-poll check interval (ms). The database is not held between checks. */
const SYNC_CHECK_MS = 700;

const limitBody = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: (c) => c.json(errorBody('payload_too_large', 'Request too large.'), 413),
});

/** A subtitle card is up to 8000 characters plus names; JSON escapes and UTF-8 need room. */
const limitSubtitleBody = bodyLimit({
  maxSize: 64 * 1024,
  onError: (c) => c.json(errorBody('payload_too_large', 'Request too large.'), 413),
});

const invalid = () => errorBody('invalid_request', 'Invalid request.');
const notFound = () => errorBody('not_found', 'Not found.');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readJson(c: { req: { text: () => Promise<string> } }): Promise<unknown> {
  try {
    return JSON.parse(await c.req.text());
  } catch {
    return undefined;
  }
}

/** Waits `ms`, or less when the request is aborted. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

/** Stored direct messages under /m (ADR-0025). Every route needs a signed-in account. */
export function messagingRoute(
  config: AppConfig,
  db: Database,
  logger: Logger,
  livekit: LiveKitGateway,
) {
  const route = new Hono<{ Variables: AuthVariables }>();
  const auth = requireAuth(config.jwtSecret);
  const proxy = config.trustedProxyHeader;
  const presence = createPresence();
  /** Up to where each person's app has its messages, so only news is written to the database. */
  const delivered = new Map<string, bigint>();

  route.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });
  route.use('*', auth);

  type Ctx = Context<{ Variables: AuthVariables }>;
  /** The conversation id from the path if the caller belongs to it; otherwise null. */
  async function member(c: Ctx) {
    const id = c.req.param('id') ?? '';
    if (!UUID.test(id)) return null;
    return findMembership(db, id, c.get('userId'));
  }

  route.get('/me', async (c) =>
    c.json(dmProfileSchema.parse({ discoverable: await getDiscoverable(db, c.get('userId')) })),
  );

  route.post('/me', limitBody, async (c) => {
    const request = updateDmProfileRequestSchema.safeParse(await readJson(c));
    if (!request.success) return c.json(invalid(), 400);
    await setDiscoverable(db, c.get('userId'), request.data.discoverable);
    return c.json(dmProfileSchema.parse({ discoverable: request.data.discoverable }));
  });

  route.get('/users', userRateLimit(db, DM_RATE_RULES.SEARCH), async (c) => {
    const query = userSearchQuerySchema.safeParse(c.req.query());
    if (!query.success) return c.json(invalid(), 400);
    const found = await searchUsers(db, c.get('userId'), query.data.q);
    return c.json(userSearchResponseSchema.parse({ users: found }));
  });

  route.post('/conversations', limitBody, userRateLimit(db, DM_RATE_RULES.OPEN), async (c) => {
    const request = openConversationRequestSchema.safeParse(await readJson(c));
    if (!request.success) return c.json(invalid(), 400);
    const userId = c.get('userId');
    const result = await openConversation(db, userId, request.data.userId);
    if (result.kind === 'self') return c.json(invalid(), 400);
    if (result.kind === 'not_found') return c.json(notFound(), 404);
    const [conversation] = await conversationSummaries(db, userId, [result.conversationId]);
    if (!conversation) return c.json(notFound(), 404);
    return c.json(anyConversationSchema.parse(conversation), result.created ? 201 : 200);
  });

  route.get('/conversations', async (c) =>
    c.json(
      anyConversationListResponseSchema.parse({
        conversations: await conversationSummaries(db, c.get('userId')),
      }),
    ),
  );

  route.get('/conversations/:id/messages', async (c) => {
    const conversation = await member(c);
    if (!conversation) return c.json(notFound(), 404);
    const query = messagePageQuerySchema.safeParse(c.req.query());
    if (!query.success) return c.json(invalid(), 400);
    const page = await listMessages(db, conversation, query.data.before, query.data.limit);
    return c.json(messagePageResponseSchema.parse(page));
  });

  route.post(
    '/conversations/:id/messages',
    limitBody,
    userRateLimit(db, DM_RATE_RULES.SEND),
    async (c) => {
      const conversation = await member(c);
      if (!conversation) return c.json(notFound(), 404);
      // Room chats are written from the call (POST /m/rooms/:code/messages).
      if (conversation.kind !== 'direct') {
        return c.json(errorBody('forbidden', 'Send room messages from the call.'), 403);
      }
      const request = sendMessageRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(invalid(), 400);
      const result = await sendMessage(
        db,
        conversation.id,
        c.get('userId'),
        request.data.text,
        request.data.clientId,
      );
      if (result.kind === 'conflict') {
        return c.json(errorBody('conflict', 'That message id was already used.'), 409);
      }
      return c.json(dmMessageSchema.parse(result.message), result.created ? 201 : 200);
    },
  );

  /** POST /m/conversations/:id/subtitles: a subtitle card in a direct chat (ADR-0030). */
  route.post(
    '/conversations/:id/subtitles',
    limitSubtitleBody,
    userRateLimit(db, DM_RATE_RULES.ROOM_SUBTITLES),
    async (c) => {
      const conversation = await member(c);
      if (!conversation) return c.json(notFound(), 404);
      if (conversation.kind !== 'direct') {
        return c.json(errorBody('forbidden', 'Send room subtitles from the room.'), 403);
      }
      const request = sendRoomSubtitlesRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(invalid(), 400);
      const result = await sendSubtitles(
        db,
        conversation.id,
        c.get('userId'),
        request.data.card,
        request.data.clientId,
      );
      if (result.kind === 'conflict') {
        return c.json(errorBody('conflict', 'That message id was already used.'), 409);
      }
      return c.json(dmMessageSchema.parse(result.message), result.created ? 201 : 200);
    },
  );

  /** DELETE /m/conversations/:id/messages/:messageId: delete your own message for everyone. */
  route.delete(
    '/conversations/:id/messages/:messageId',
    userRateLimit(db, DM_RATE_RULES.SEND),
    async (c) => {
      const conversation = await member(c);
      if (!conversation) return c.json(notFound(), 404);
      const messageId = dmMessageIdSchema.safeParse(c.req.param('messageId'));
      if (!messageId.success) return c.json(invalid(), 400);
      const result = await deleteMessage(db, conversation, messageId.data, c.get('userId'));
      if (result.kind === 'not_found') return c.json(notFound(), 404);
      if (result.kind === 'forbidden') {
        return c.json(errorBody('forbidden', 'You can only delete your own messages.'), 403);
      }
      return c.json(dmMessageSchema.parse(result.message));
    },
  );

  route.post('/conversations/:id/read', limitBody, async (c) => {
    const conversation = await member(c);
    if (!conversation) return c.json(notFound(), 404);
    const request = markReadRequestSchema.safeParse(await readJson(c));
    if (!request.success) return c.json(invalid(), 400);
    await markRead(db, conversation.id, c.get('userId'), request.data.lastReadId);
    return c.body(null, 204);
  });

  /**
   * POST /m/conversations/:id/calls: makes a room like POST /rooms (same limits, same audit) and
   * stores the invitation. A repeated tap within CALL_RING_SECONDS returns the same invitation.
   */
  route.post(
    '/conversations/:id/calls',
    limitBody,
    userRateLimit(db, DM_RATE_RULES.CALL),
    async (c) => {
      const conversation = await member(c);
      if (!conversation || conversation.kind !== 'direct') return c.json(notFound(), 404);
      const request = startCallRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(invalid(), 400);
      const userId = c.get('userId');

      // One live call room per conversation: serialize per conversation, then join or create.
      return db.transaction(async (tx) => {
        const txDb = tx as unknown as typeof db;
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${conversation.id}))`);
        const live = await findLiveCall(txDb, conversation.id);
        if (live?.roomCode) {
          const [withCall] = await withCalls(txDb, [live]);
          return c.json(
            startCallResponseSchema.parse({
              roomCode: live.roomCode,
              message: withCall,
              joined: true,
            }),
          );
        }

        // Reuse the conversation's newest open room, even when empty: no new room, no limit check.
        // A locked room is never reused (the owner's lock must not be bypassed, and the other
        // person could not join it); neither is one about to expire.
        const reuse = await findReusableRoom(txDb, conversation.id);
        if (reuse) {
          await livekit.createRoom(reuse.code);
          const invite = await insertCallInvite(
            txDb,
            conversation.id,
            userId,
            reuse.code,
            request.data.media,
          );
          // A new call starts: clear the previous call's state (earlier cards keep their own
          // outcome, computed from participant rows, see withCalls).
          await resetCallState(txDb, reuse.id);
          const [withCall] = await withCalls(txDb, [invite]);
          return c.json(
            startCallResponseSchema.parse({ roomCode: reuse.code, message: withCall }),
            201,
          );
        }

        // Chat rooms are exempt from the open-room limits (createRoom with an origin).
        const created = await createRoom(txDb, userId, config.limits, new Date(), {
          originConversationId: conversation.id,
        });
        if (created.kind !== 'ok') {
          return c.json(
            errorBody(created.kind, 'Room limit reached. End a room and try again.'),
            403,
          );
        }
        const { room } = created;
        await livekit.createRoom(room.code);
        const message = await insertCallInvite(
          txDb,
          conversation.id,
          userId,
          room.code,
          request.data.media,
        );
        await audit(txDb, logger, {
          event: 'room_create',
          actorIdentity: `user:${userId}`,
          roomId: room.id,
          address: clientAddress(c, proxy),
        });
        return c.json(startCallResponseSchema.parse({ roomCode: room.code, message }), 201);
      });
    },
  );

  /** GET /m/sync: new messages across all conversations; waits up to `wait` seconds for news. */
  route.get('/sync', userRateLimit(db, DM_RATE_RULES.SYNC), async (c) => {
    const query = syncQuerySchema.safeParse(c.req.query());
    if (!query.success) return c.json(invalid(), 400);
    const userId = c.get('userId');
    presence.seen(userId);
    const { after, callAfter, deletedAfter: deletedAfterRev, wait } = query.data;
    // Asking for what comes after a message means having it.
    if (BigInt(after) > (delivered.get(userId) ?? 0n)) {
      await markDelivered(db, userId, after);
      delivered.set(userId, BigInt(after));
    }
    const deadline = Date.now() + wait * 1000;
    const signal = c.req.raw.signal;

    // Each check is its own short query: no database connection is held while waiting.
    // A first sync (no callAfter) only learns the current call cursor.
    let callCursor = callAfter ?? (await currentCallCursor(db));
    // Same for deletes: a first sync starts from now (older pages already carry their tombstones).
    let deletedCursor = deletedAfterRev ?? (await currentDeletedCursor(db));
    const check = async () => {
      const found = await messagesAfter(db, userId, after);
      const calls =
        callAfter === undefined
          ? { updates: [], cursor: callCursor }
          : await callUpdatesAfter(db, userId, callAfter);
      const deletes =
        deletedAfterRev === undefined
          ? { messages: [], cursor: deletedCursor }
          : await deletedAfter(db, userId, deletedAfterRev);
      return { found, calls, deletes };
    };
    let { found, calls, deletes } = await check();
    while (
      found.messages.length === 0 &&
      calls.updates.length === 0 &&
      deletes.messages.length === 0 &&
      !signal.aborted &&
      Date.now() < deadline
    ) {
      await sleep(Math.min(SYNC_CHECK_MS, Math.max(0, deadline - Date.now())), signal);
      if (signal.aborted) break;
      ({ found, calls, deletes } = await check());
    }
    callCursor = calls.cursor;
    deletedCursor = deletes.cursor;

    // Conversations with a new or deleted message come back too: their last-message preview may change.
    const ids = [
      ...new Set([...found.messages, ...deletes.messages].map((message) => message.conversationId)),
    ];
    const conversations = await conversationSummaries(db, userId, ids);
    const last = found.messages[found.messages.length - 1];
    const receipts = await receiptsFor(db, userId);
    const receiptsTag = createHash('sha256')
      .update(JSON.stringify(receipts))
      .digest('base64url')
      .slice(0, 16);
    return c.json(
      syncResponseSchema.parse({
        messages: found.messages,
        conversations,
        callUpdates: calls.updates,
        callCursor,
        deletedMessages: deletes.messages,
        deletedCursor,
        roomConversationIds: await openRoomConversationIds(db, userId),
        onlineUserIds: await openChatPeople(db, userId, presence.online()),
        ...(receiptsTag === query.data.receipts ? {} : { receipts }),
        receiptsTag,
        cursor: last?.id ?? after,
        hasMore: found.hasMore,
      }),
    );
  });

  /**
   * POST /m/rooms/:code/messages: an in-call message, stored for account users (ADR-0028).
   * Where it goes: the 1:1 the call started from, or the room's group chat.
   */
  route.post(
    '/rooms/:code/messages',
    limitBody,
    userRateLimit(db, DM_RATE_RULES.ROOM_SEND),
    async (c) => {
      const code = roomCodeSchema.safeParse(c.req.param('code'));
      if (!code.success) return c.json(invalid(), 400);
      const request = sendRoomMessageRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(invalid(), 400);
      const result = await sendRoomMessage(db, livekit, {
        userId: c.get('userId'),
        roomCode: code.data,
        text: request.data.text,
        clientId: request.data.clientId,
      });
      if (result.kind === 'not_found') return c.json(notFound(), 404);
      if (result.kind === 'conflict') {
        return c.json(errorBody('conflict', 'That message id was already used.'), 409);
      }
      if (result.kind === 'forbidden') {
        const text =
          result.reason === 'chat_closed'
            ? 'The owner closed the chat.'
            : result.reason === 'removed'
              ? 'You were removed from this room.'
              : 'Join the call to send messages.';
        return c.json(errorBody('forbidden', text), 403);
      }
      return c.json(
        roomMessageResponseSchema.parse({
          conversationId: result.conversationId,
          message: result.message,
          stored: true,
        }),
        result.created ? 201 : 200,
      );
    },
  );

  /**
   * POST /m/rooms/:code/subtitles: a subtitle card (ADR-0030), routed like an in-call message
   * (ADR-0028); also allowed after the call ended while the room is open, for a participant.
   */
  route.post(
    '/rooms/:code/subtitles',
    limitSubtitleBody,
    userRateLimit(db, DM_RATE_RULES.ROOM_SUBTITLES),
    async (c) => {
      const code = roomCodeSchema.safeParse(c.req.param('code'));
      if (!code.success) return c.json(invalid(), 400);
      const request = sendRoomSubtitlesRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(invalid(), 400);
      const result = await sendRoomSubtitles(db, livekit, {
        userId: c.get('userId'),
        roomCode: code.data,
        card: request.data.card,
        clientId: request.data.clientId,
      });
      if (result.kind === 'not_found') return c.json(notFound(), 404);
      if (result.kind === 'conflict') {
        return c.json(errorBody('conflict', 'That message id was already used.'), 409);
      }
      if (result.kind === 'forbidden') {
        const text =
          result.reason === 'chat_closed'
            ? 'The owner closed the chat.'
            : result.reason === 'removed'
              ? 'You were removed from this room.'
              : 'Only people who took part in the call can send its subtitles.';
        return c.json(errorBody('forbidden', text), 403);
      }
      return c.json(
        roomMessageResponseSchema.parse({
          conversationId: result.conversationId,
          message: result.message,
          stored: true,
        }),
        result.created ? 201 : 200,
      );
    },
  );

  /** DELETE /m/rooms/:code/messages/:messageId: delete your own message in a room chat. */
  route.delete(
    '/rooms/:code/messages/:messageId',
    userRateLimit(db, DM_RATE_RULES.ROOM_SEND),
    async (c) => {
      const code = roomCodeSchema.safeParse(c.req.param('code'));
      const messageId = dmMessageIdSchema.safeParse(c.req.param('messageId'));
      if (!code.success || !messageId.success) return c.json(invalid(), 400);
      const result = await deleteRoomMessage(db, {
        userId: c.get('userId'),
        roomCode: code.data,
        messageId: messageId.data,
      });
      if (result.kind === 'not_found') return c.json(notFound(), 404);
      if (result.kind === 'forbidden') {
        return c.json(errorBody('forbidden', 'You can only delete your own messages.'), 403);
      }
      return c.json(dmMessageSchema.parse(result.message));
    },
  );

  /** GET /m/rooms/recent: rooms the account joined by code, newest first (open or ended). */
  route.get('/rooms/recent', async (c) =>
    c.json(recentRoomsResponseSchema.parse({ rooms: await listSavedRooms(db, c.get('userId')) })),
  );

  /** DELETE /m/rooms/recent/:code: forget a saved room. */
  route.delete('/rooms/recent/:code', async (c) => {
    const code = roomCodeSchema.safeParse(c.req.param('code'));
    if (!code.success) return c.json(invalid(), 400);
    await forgetSavedRoom(db, c.get('userId'), code.data);
    return c.body(null, 204);
  });

  return route;
}
