import { eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import {
  conversationListResponseSchema,
  conversationSchema,
  dmProfileSchema,
  markReadRequestSchema,
  messagePageQuerySchema,
  messagePageResponseSchema,
  openConversationRequestSchema,
  sendMessageRequestSchema,
  startCallRequestSchema,
  startCallResponseSchema,
  syncQuerySchema,
  syncResponseSchema,
  updateDmProfileRequestSchema,
  userSearchQuerySchema,
  userSearchResponseSchema,
  dmMessageSchema,
} from '@hostbridge/shared';
import { audit } from '../audit';
import { requireAuth, type AuthVariables } from '../auth/middleware';
import { clientAddress } from '../client-address';
import type { AppConfig } from '../config';
import type { Database } from '../db/client';
import { rooms } from '../db/schema';
import type { LiveKitGateway } from '../livekit-gateway';
import type { Logger } from '../logger';
import { errorBody } from '../routes/errors';
import { createRoom } from '../rooms';
import { DM_RATE_RULES, userRateLimit } from './rate';
import {
  conversationSummaries,
  findMembership,
  findRecentCall,
  getDiscoverable,
  insertCallInvite,
  listMessages,
  markRead,
  messagesAfter,
  openConversation,
  searchUsers,
  sendMessage,
  setDiscoverable,
} from './service';

const MAX_BODY_BYTES = 4096;
/** Long-poll check interval (ms). The database is not held between checks. */
const SYNC_CHECK_MS = 2000;

const limitBody = bodyLimit({
  maxSize: MAX_BODY_BYTES,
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

  route.post('/conversations', limitBody, async (c) => {
    const request = openConversationRequestSchema.safeParse(await readJson(c));
    if (!request.success) return c.json(invalid(), 400);
    const userId = c.get('userId');
    const result = await openConversation(db, userId, request.data.userId);
    if (result.kind === 'self') return c.json(invalid(), 400);
    if (result.kind === 'not_found') return c.json(notFound(), 404);
    const [conversation] = await conversationSummaries(db, userId, [result.conversationId]);
    if (!conversation) return c.json(notFound(), 404);
    return c.json(conversationSchema.parse(conversation), result.created ? 201 : 200);
  });

  route.get('/conversations', async (c) =>
    c.json(
      conversationListResponseSchema.parse({
        conversations: await conversationSummaries(db, c.get('userId')),
      }),
    ),
  );

  route.get('/conversations/:id/messages', async (c) => {
    const conversation = await member(c);
    if (!conversation) return c.json(notFound(), 404);
    const query = messagePageQuerySchema.safeParse(c.req.query());
    if (!query.success) return c.json(invalid(), 400);
    const page = await listMessages(db, conversation.id, query.data.before, query.data.limit);
    return c.json(messagePageResponseSchema.parse(page));
  });

  route.post(
    '/conversations/:id/messages',
    limitBody,
    userRateLimit(db, DM_RATE_RULES.SEND),
    async (c) => {
      const conversation = await member(c);
      if (!conversation) return c.json(notFound(), 404);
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
      if (!conversation) return c.json(notFound(), 404);
      const request = startCallRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(invalid(), 400);
      const userId = c.get('userId');

      const recent = await findRecentCall(db, conversation.id, userId);
      if (recent?.roomCode) {
        return c.json(
          startCallResponseSchema.parse({ roomCode: recent.roomCode, message: recent }),
        );
      }

      const created = await createRoom(db, userId, config.limits);
      if (created.kind !== 'ok') {
        return c.json(errorBody('forbidden', 'Room limit reached. End a room and try again.'), 403);
      }
      const { room } = created;
      try {
        await livekit.createRoom(room.code);
        const message = await insertCallInvite(
          db,
          conversation.id,
          userId,
          room.code,
          request.data.media,
        );
        await audit(db, logger, {
          event: 'room_create',
          actorIdentity: `user:${userId}`,
          roomId: room.id,
          address: clientAddress(c, proxy),
        });
        return c.json(startCallResponseSchema.parse({ roomCode: room.code, message }), 201);
      } catch (error) {
        // Do not leave a room nobody was told about.
        await db.update(rooms).set({ endedAt: new Date() }).where(eq(rooms.id, room.id));
        throw error;
      }
    },
  );

  /** GET /m/sync: new messages across all conversations; waits up to `wait` seconds for news. */
  route.get('/sync', userRateLimit(db, DM_RATE_RULES.SYNC), async (c) => {
    const query = syncQuerySchema.safeParse(c.req.query());
    if (!query.success) return c.json(invalid(), 400);
    const userId = c.get('userId');
    const { after, wait } = query.data;
    const deadline = Date.now() + wait * 1000;
    const signal = c.req.raw.signal;

    // Each check is its own short query: no database connection is held while waiting.
    let found = await messagesAfter(db, userId, after);
    while (found.messages.length === 0 && !signal.aborted && Date.now() < deadline) {
      await sleep(Math.min(SYNC_CHECK_MS, Math.max(0, deadline - Date.now())), signal);
      if (signal.aborted) break;
      found = await messagesAfter(db, userId, after);
    }

    const ids = [...new Set(found.messages.map((message) => message.conversationId))];
    const conversations = await conversationSummaries(db, userId, ids);
    const last = found.messages[found.messages.length - 1];
    return c.json(
      syncResponseSchema.parse({
        messages: found.messages,
        conversations,
        cursor: last?.id ?? after,
        hasMore: found.hasMore,
      }),
    );
  });

  return route;
}
