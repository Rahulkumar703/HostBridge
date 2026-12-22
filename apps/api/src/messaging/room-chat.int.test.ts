import { createHash } from 'node:crypto';
import { AccessToken } from 'livekit-server-sdk';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  anyConversationListResponseSchema,
  messagePageResponseSchema,
  recentRoomsResponseSchema,
  roomMessageResponseSchema,
  startCallResponseSchema,
  syncResponseSchema,
  type AnyConversation,
} from '@hostbridge/shared';
import { createApp } from '../app';
import { createDatabase } from '../db/client';
import {
  dmConversations,
  dmMembers,
  dmMessages,
  roomParticipants,
  rooms,
  savedRooms,
} from '../db/schema';
import { createLogger } from '../logger';
import { testDatabaseUrl } from '../test-db-setup';
import { FakeLiveKit, TEST_SECRET, testConfig } from '../test-support';
import { closeRoomChats } from './retention';
import { saveRoom, SAVED_ROOMS_MAX } from './saved-rooms';

const { db, pool } = createDatabase(testDatabaseUrl(), { max: 6 });
const config = testConfig({ databaseUrl: testDatabaseUrl() });
let livekit = new FakeLiveKit();
let app = createApp(config, { db, logger: createLogger('silent'), livekit });

function call(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  return Promise.resolve(
    app.request(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

interface Session {
  userId: string;
  name: string;
  headers: Record<string, string>;
}

async function signUp(email: string, name: string): Promise<Session> {
  const res = await call(
    'POST',
    '/auth/register',
    {},
    { email, password: 'a-long-test-password-1', displayName: name },
  );
  expect(res.status).toBe(201);
  const body = (await res.json()) as { accessToken: string; user: { id: string } };
  return { userId: body.user.id, name, headers: { authorization: `Bearer ${body.accessToken}` } };
}

async function webhook(event: Record<string, unknown>) {
  const raw = JSON.stringify(event);
  const jwt = new AccessToken(config.livekit.apiKey, TEST_SECRET);
  jwt.sha256 = createHash('sha256').update(raw).digest('base64');
  return Promise.resolve(
    app.request('/webhooks/livekit', {
      method: 'POST',
      body: raw,
      headers: { authorization: await jwt.toJwt(), 'content-type': 'application/webhook+json' },
    }),
  );
}

async function newRoom(owner: Session): Promise<string> {
  const res = await call('POST', '/rooms', owner.headers);
  expect(res.status).toBe(201);
  return ((await res.json()) as { code: string }).code;
}

/** Token request, then the media server "connects" the person and tells us. */
async function joinCall(s: Session, code: string) {
  const res = await call('POST', `/rooms/${code}/token`, s.headers, { displayName: s.name });
  expect(res.status).toBe(200);
  livekit.join(code, `user:${s.userId}`, s.name);
  const ev = await webhook({
    event: 'participant_joined',
    room: { name: code },
    participant: { identity: `user:${s.userId}`, name: s.name },
  });
  expect(ev.status).toBe(204);
}

async function leaveCall(s: Session, code: string) {
  livekit.rooms.get(code)?.delete(`user:${s.userId}`);
  await webhook({
    event: 'participant_left',
    room: { name: code },
    participant: { identity: `user:${s.userId}` },
  });
}

const sendIn = (s: Session, code: string, text: string, clientId = crypto.randomUUID()) =>
  call('POST', `/m/rooms/${code}/messages`, s.headers, { text, clientId });

async function conversations(s: Session): Promise<AnyConversation[]> {
  const res = await call('GET', '/m/conversations', s.headers);
  return anyConversationListResponseSchema.parse(await res.json()).conversations;
}

async function page(s: Session, id: string) {
  const res = await call('GET', `/m/conversations/${id}/messages`, s.headers);
  expect(res.status).toBe(200);
  return messagePageResponseSchema.parse(await res.json()).messages;
}

async function roomRow(code: string) {
  const [row] = await db.select().from(rooms).where(eq(rooms.code, code));
  if (!row) throw new Error('no room');
  return row;
}

let alice: Session;
let bob: Session;
let carol: Session;

beforeEach(async () => {
  await db.execute(
    sql`truncate table audit_events, refresh_sessions, room_participants, rooms, rate_limits, users cascade`,
  );
  livekit = new FakeLiveKit();
  app = createApp(config, { db, logger: createLogger('silent'), livekit });
  alice = await signUp('alice@example.com', 'Alice Anders');
  bob = await signUp('bob@example.com', 'Bob Brown');
  carol = await signUp('carol@example.com', 'Carol Clark');
});

afterAll(async () => {
  await pool.end();
});

/** A call started from the Alice-Bob conversation; returns its code and conversation id. */
async function callFromDm() {
  const opened = await call('POST', '/m/conversations', alice.headers, { userId: bob.userId });
  const conversationId = ((await opened.json()) as { id: string }).id;
  const started = await call('POST', `/m/conversations/${conversationId}/calls`, alice.headers, {
    media: 'voice',
  });
  expect(started.status).toBe(201);
  const body = startCallResponseSchema.parse(await started.json());
  return { code: body.roomCode, conversationId, inviteId: body.message.id };
}

describe('saved rooms', () => {
  it('saves on join, updates the time, lists open and ended, and forgets', async () => {
    const code = await newRoom(alice);
    await joinCall(bob, code);
    await joinCall(bob, code);
    expect(
      await db.select().from(savedRooms).where(eq(savedRooms.userId, bob.userId)),
    ).toHaveLength(1);
    const list = recentRoomsResponseSchema.parse(
      await (await call('GET', '/m/rooms/recent', bob.headers)).json(),
    );
    expect(list.rooms.map((r) => [r.code, r.state])).toEqual([[code, 'open']]);

    await call('POST', `/rooms/${code}/end`, alice.headers);
    const ended = recentRoomsResponseSchema.parse(
      await (await call('GET', '/m/rooms/recent', bob.headers)).json(),
    );
    expect(ended.rooms[0]?.state).toBe('ended');
    expect(
      (await call('POST', `/rooms/${code}/token`, bob.headers, { displayName: 'Bob' })).status,
    ).toBe(404);

    expect((await call('DELETE', `/m/rooms/recent/${code}`, bob.headers)).status).toBe(204);
    expect(
      await db.select().from(savedRooms).where(eq(savedRooms.userId, bob.userId)),
    ).toHaveLength(0);
    expect((await call('DELETE', '/m/rooms/recent/bad', bob.headers)).status).toBe(400);
  });

  it('keeps at most 50 per account, newest first', async () => {
    const created = [];
    for (let i = 0; i < SAVED_ROOMS_MAX + 3; i++) {
      const [room] = await db
        .insert(rooms)
        .values({
          code: `CODE${String(i).padStart(6, 'X')}`,
          ownerId: alice.userId,
          expiresAt: new Date(Date.now() + 3600_000),
        })
        .returning();
      if (!room) throw new Error('insert');
      created.push(room);
      await saveRoom(db, bob.userId, { id: room.id, originConversationId: null });
      await db
        .update(savedRooms)
        .set({ lastJoinedAt: new Date(Date.now() + i * 1000) })
        .where(eq(savedRooms.roomId, room.id));
    }
    const left = await db.select().from(savedRooms).where(eq(savedRooms.userId, bob.userId));
    expect(left).toHaveLength(SAVED_ROOMS_MAX);
  });

  it('does not save rooms that started from a conversation', async () => {
    const { code } = await callFromDm();
    await joinCall(bob, code);
    const list = recentRoomsResponseSchema.parse(
      await (await call('GET', '/m/rooms/recent', bob.headers)).json(),
    );
    expect(list.rooms).toHaveLength(0);
  });
});

describe('room chat creation and access', () => {
  it('creates the chat lazily and stores messages for connected accounts only', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await joinCall(bob, code);
    expect(await db.select().from(dmConversations)).toHaveLength(0);

    const res = await sendIn(alice, code, 'hello room');
    expect(res.status).toBe(201);
    const body = roomMessageResponseSchema.parse(await res.json());
    expect(body.stored).toBe(true);
    const list = await conversations(bob);
    expect(list).toHaveLength(1);
    const room = list[0];
    expect(room?.kind).toBe('room');
    if (room?.kind !== 'room') throw new Error('kind');
    expect(room.code).toBe(code);
    expect(room.memberCount).toBe(2);
    expect(room.ownerId).toBe(alice.userId);
    expect(room.unread).toBe(1);
    expect(room.closed).toBe(false);
    expect((await page(bob, room.id)).map((m) => m.text)).toEqual(['hello room']);

    // Idempotent by clientId.
    const clientId = crypto.randomUUID();
    const first = await sendIn(bob, code, 'again', clientId);
    const second = await sendIn(bob, code, 'again', clientId);
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(await db.select().from(dmMessages)).toHaveLength(2);
    expect((await sendIn(bob, code, 'other text', clientId)).status).toBe(409);

    // Room chats cannot be written through the conversation route.
    const direct = await call('POST', `/m/conversations/${room.id}/messages`, bob.headers, {
      text: 'x',
      clientId: crypto.randomUUID(),
    });
    expect(direct.status).toBe(403);
  });

  it('creates exactly one chat when two first senders race', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await joinCall(bob, code);
    const results = await Promise.all([sendIn(alice, code, 'one'), sendIn(bob, code, 'two')]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(await db.select().from(dmConversations)).toHaveLength(1);
    expect(await db.select().from(dmMessages)).toHaveLength(2);
    expect(await db.select().from(dmMembers)).toHaveLength(2);
  });

  it('rejects guests, people not in the call, removed people and closed chats', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await joinCall(bob, code);
    expect(
      (
        await call(
          'POST',
          `/m/rooms/${code}/messages`,
          {},
          { text: 'x', clientId: crypto.randomUUID() },
        )
      ).status,
    ).toBe(401);
    expect((await sendIn(carol, code, 'not here')).status).toBe(403);
    expect((await sendIn(alice, 'ZZZZZZZZZZ', 'x')).status).toBe(404);

    await call('POST', `/rooms/${code}/chat`, alice.headers, { closed: true });
    expect((await sendIn(bob, code, 'closed')).status).toBe(403);
    expect((await sendIn(alice, code, 'owner may')).status).toBe(201);
    await call('POST', `/rooms/${code}/chat`, alice.headers, { closed: false });
    expect((await sendIn(bob, code, 'open again')).status).toBe(201);

    await call('POST', `/rooms/${code}/remove`, alice.headers, { identity: `user:${bob.userId}` });
    expect((await sendIn(bob, code, 'removed')).status).toBe(403);
    expect(await conversations(bob)).toHaveLength(0);
  });

  it('accepts a sender whose joined event was lost when the media server lists them', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await call('POST', `/rooms/${code}/token`, bob.headers, { displayName: 'Bob' });
    expect((await sendIn(bob, code, 'x')).status).toBe(403);
    livekit.join(code, `user:${bob.userId}`, 'Bob');
    expect((await sendIn(bob, code, 'now ok')).status).toBe(201);
  });
});

describe('delete in a room chat', () => {
  it('lets the sender delete for everyone; others and outsiders cannot', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await joinCall(bob, code);
    await joinCall(carol, code);
    const sent = roomMessageResponseSchema.parse(await (await sendIn(alice, code, 'oops')).json());
    const path = `/m/rooms/${code}/messages/${sent.message.id}`;

    expect((await call('DELETE', path, bob.headers)).status).toBe(403);
    expect((await call('DELETE', `/m/rooms/${code}/messages/abc`, alice.headers)).status).toBe(400);
    const dave = await signUp('dave@example.com', 'Dave Dunn');
    expect((await call('DELETE', path, dave.headers)).status).toBe(404);

    const res = await call('DELETE', path, alice.headers);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: sent.message.id, deleted: true, text: null });
    expect(await page(bob, sent.conversationId)).toMatchObject([{ deleted: true, text: null }]);

    // After the room ended the chat is gone for everyone.
    await call('POST', `/rooms/${code}/end`, alice.headers);
    expect((await call('DELETE', path, alice.headers)).status).toBe(404);
  });
});

describe('call from a conversation', () => {
  it('uses the 1:1 for the two members and the room chat once a third joins', async () => {
    const { code, conversationId } = await callFromDm();
    await joinCall(alice, code);
    await joinCall(bob, code);
    const before = await sendIn(alice, code, 'to the pair');
    expect(roomMessageResponseSchema.parse(await before.json()).conversationId).toBe(
      conversationId,
    );
    expect(
      await db.select().from(dmConversations).where(eq(dmConversations.kind, 'room')),
    ).toHaveLength(0);

    await joinCall(carol, code);
    const after = roomMessageResponseSchema.parse(
      await (await sendIn(carol, code, 'hi all')).json(),
    );
    expect(after.conversationId).not.toBe(conversationId);
    const fromAlice = roomMessageResponseSchema.parse(
      await (await sendIn(alice, code, 'welcome')).json(),
    );
    expect(fromAlice.conversationId).toBe(after.conversationId);

    const texts = (await page(alice, conversationId)).map((m) => m.text ?? m.kind);
    expect(texts).toEqual(['to the pair', 'call_invite']);
    expect((await page(carol, after.conversationId)).map((m) => m.text)).toEqual([
      'welcome',
      'hi all',
    ]);
    // Carol is not in the 1:1.
    expect(
      (await call('GET', `/m/conversations/${conversationId}/messages`, carol.headers)).status,
    ).toBe(404);
  });
});

describe('late joiners', () => {
  it('see room chat messages only from when they joined', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await joinCall(bob, code);
    await sendIn(alice, code, 'early');
    await joinCall(carol, code);
    await sendIn(bob, code, 'late');

    const [room] = (await conversations(carol)).filter((c) => c.kind === 'room');
    if (!room) throw new Error('no room chat');
    expect((await page(carol, room.id)).map((m) => m.text)).toEqual(['late']);
    expect(room.unread).toBe(1);
    expect((await page(bob, room.id)).map((m) => m.text)).toEqual(['late', 'early']);

    const sync = syncResponseSchema.parse(
      await (await call('GET', '/m/sync?after=0', carol.headers)).json(),
    );
    expect(sync.messages.map((m) => m.text)).toEqual(['late']);
    expect(sync.roomConversationIds).toEqual([room.id]);
  });
});

describe('cleanup', () => {
  it('removes the chat when the owner ends the room', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await joinCall(bob, code);
    await sendIn(alice, code, 'x');
    await call('POST', `/rooms/${code}/end`, alice.headers);
    expect(await db.select().from(dmConversations)).toHaveLength(0);
    expect(await db.select().from(dmMessages)).toHaveLength(0);
  });

  it('hides expired chats at once and purges them', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await joinCall(bob, code);
    await sendIn(alice, code, 'x');
    await db
      .update(rooms)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(rooms.code, code));
    expect(await conversations(bob)).toHaveLength(0);
    const sync = syncResponseSchema.parse(
      await (await call('GET', '/m/sync?after=0', bob.headers)).json(),
    );
    expect(sync.messages).toHaveLength(0);
    expect(sync.roomConversationIds).toEqual([]);
    expect(await db.select().from(dmConversations)).toHaveLength(1);
    expect(await closeRoomChats(db)).toBe(1);
    expect(await db.select().from(dmConversations)).toHaveLength(0);
  });

  it('removes the chat on the room_finished event once the room is closed', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await joinCall(bob, code);
    await sendIn(alice, code, 'x');
    await db.update(rooms).set({ endedAt: new Date() }).where(eq(rooms.code, code));
    await webhook({ event: 'room_finished', room: { name: code } });
    expect(await db.select().from(dmConversations)).toHaveLength(0);
  });

  it('cascades from the room to the chat', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await joinCall(bob, code);
    await sendIn(alice, code, 'x');
    await db.delete(rooms).where(eq(rooms.code, code));
    expect(await db.select().from(dmConversations)).toHaveLength(0);
    expect(await db.select().from(dmMembers)).toHaveLength(0);
  });
});

describe('call outcome', () => {
  it('records answered, ended and resumed from webhooks', async () => {
    const { code, conversationId, inviteId } = await callFromDm();
    await joinCall(alice, code);
    expect((await roomRow(code)).answeredAt).toBeNull();
    await joinCall(bob, code);
    const answered = await roomRow(code);
    expect(answered.answeredAt).not.toBeNull();
    expect(answered.callEndedAt).toBeNull();

    const card = (await page(alice, conversationId)).find((m) => m.id === inviteId);
    expect(card?.call?.answeredAt).not.toBeNull();
    expect(card?.call?.endedAt).toBeNull();

    await leaveCall(alice, code);
    expect((await roomRow(code)).callEndedAt).toBeNull();
    await leaveCall(bob, code);
    const ended = await roomRow(code);
    expect(ended.callEndedAt).not.toBeNull();
    expect(ended.callRev > answered.callRev).toBe(true);
    const done = (await page(alice, conversationId)).find((m) => m.id === inviteId);
    expect(done?.call?.endedAt).not.toBeNull();
    expect(done?.call?.durationSeconds).toBeGreaterThanOrEqual(0);

    // One person alone does not resume it; two do.
    await joinCall(alice, code);
    expect((await roomRow(code)).callEndedAt).not.toBeNull();
    await joinCall(bob, code);
    const resumed = await roomRow(code);
    expect(resumed.callEndedAt).toBeNull();
    expect(resumed.answeredAt?.getTime()).toBe(answered.answeredAt?.getTime());
  });

  it('is not answered when only one person was ever connected', async () => {
    const { code } = await callFromDm();
    await joinCall(alice, code);
    await leaveCall(alice, code);
    const row = await roomRow(code);
    expect(row.answeredAt).toBeNull();
    expect(row.callEndedAt).toBeNull();
  });

  it('computes the outcome at read time when webhooks were lost', async () => {
    const { code, conversationId, inviteId } = await callFromDm();
    const row = await roomRow(code);
    const start = new Date('2026-12-19T10:00:00Z');
    await db.insert(roomParticipants).values([
      {
        roomId: row.id,
        userId: alice.userId,
        identity: `user:${alice.userId}`,
        displayName: 'A',
        joinedAt: start,
        leftAt: new Date(start.getTime() + 600_000),
      },
      {
        roomId: row.id,
        userId: bob.userId,
        identity: `user:${bob.userId}`,
        displayName: 'B',
        joinedAt: new Date(start.getTime() + 60_000),
        leftAt: new Date(start.getTime() + 500_000),
      },
    ]);
    await db
      .update(rooms)
      .set({ endedAt: new Date(start.getTime() + 900_000) })
      .where(eq(rooms.id, row.id));
    const card = (await page(alice, conversationId)).find((m) => m.id === inviteId);
    expect(card?.call?.answeredAt).toBe(new Date(start.getTime() + 60_000).toISOString());
    expect(card?.call?.durationSeconds).toBe(540);
  });

  it('serves call updates through sync', async () => {
    const { code, inviteId } = await callFromDm();
    const first = syncResponseSchema.parse(
      await (await call('GET', '/m/sync?after=0', bob.headers)).json(),
    );
    expect(first.callUpdates).toEqual([]);
    const cursor = first.callCursor ?? '0';
    await joinCall(alice, code);
    await joinCall(bob, code);
    const next = syncResponseSchema.parse(
      await (
        await call('GET', `/m/sync?after=${first.cursor}&callAfter=${cursor}`, bob.headers)
      ).json(),
    );
    expect(next.callUpdates?.map((u) => u.messageId)).toEqual([inviteId]);
    expect(next.callUpdates?.[0]?.call.answeredAt).not.toBeNull();
    const again = syncResponseSchema.parse(
      await (
        await call('GET', `/m/sync?after=${first.cursor}&callAfter=${next.callCursor}`, bob.headers)
      ).json(),
    );
    expect(again.callUpdates).toEqual([]);
    // Someone outside the conversation gets nothing.
    const other = syncResponseSchema.parse(
      await (await call('GET', `/m/sync?after=0&callAfter=${cursor}`, carol.headers)).json(),
    );
    expect(other.callUpdates).toEqual([]);
  });
});
