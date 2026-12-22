import { createHash } from 'node:crypto';
import { AccessToken } from 'livekit-server-sdk';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  anyConversationListResponseSchema,
  messagePageResponseSchema,
  roomMessageResponseSchema,
  type AnyConversation,
} from '@hostbridge/shared';
import { createApp } from '../app';
import { createDatabase } from '../db/client';
import { dmConversations, dmMessages } from '../db/schema';
import { createLogger } from '../logger';
import { testDatabaseUrl } from '../test-db-setup';
import { FakeLiveKit, TEST_SECRET, testConfig } from '../test-support';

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
  return ((await res.json()) as { code: string }).code;
}

async function joinCall(s: Session, code: string) {
  await call('POST', `/rooms/${code}/token`, s.headers, { displayName: s.name });
  livekit.join(code, `user:${s.userId}`, s.name);
  await webhook({
    event: 'participant_joined',
    room: { name: code },
    participant: { identity: `user:${s.userId}`, name: s.name },
  });
}

async function leaveCall(s: Session, code: string) {
  livekit.rooms.get(code)?.delete(`user:${s.userId}`);
  await webhook({
    event: 'participant_left',
    room: { name: code },
    participant: { identity: `user:${s.userId}` },
  });
}

const card = (text = 'hello there') => ({
  lines: [
    { speaker: 'Alice', source: 'microphone', text, atMs: 0 },
    { speaker: 'Bob', source: 'screen', text: 'hi', atMs: 1500 },
  ],
  startedAt: '2026-12-19T10:00:00.000Z',
  title: 'Standup',
});

const sendSub = (s: Session, code: string, c = card(), clientId = crypto.randomUUID()) =>
  call('POST', `/m/rooms/${code}/subtitles`, s.headers, { clientId, card: c });

async function conversations(s: Session): Promise<AnyConversation[]> {
  const res = await call('GET', '/m/conversations', s.headers);
  return anyConversationListResponseSchema.parse(await res.json()).conversations;
}

async function page(s: Session, id: string) {
  const res = await call('GET', `/m/conversations/${id}/messages`, s.headers);
  return messagePageResponseSchema.parse(await res.json()).messages;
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

describe('room subtitles (ADR-0030)', () => {
  it('lazily creates the room chat and previews the card', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await joinCall(bob, code);
    expect(await db.select().from(dmConversations)).toHaveLength(0);
    const res = await sendSub(alice, code);
    expect(res.status).toBe(201);
    const body = roomMessageResponseSchema.parse(await res.json());
    expect(body.stored).toBe(true);
    expect(body.message.kind).toBe('subtitle');
    expect(body.message.text).toBe('Subtitles (2 lines)');
    expect(body.message.subtitle?.lines).toHaveLength(2);
    expect(await db.select().from(dmConversations)).toHaveLength(1);
    const seen = await page(bob, body.conversationId);
    expect(seen[0]?.subtitle?.title).toBe('Standup');
    const list = await conversations(bob);
    expect(list[0]?.lastMessage?.text).toBe('Subtitles (2 lines)');
  });

  it('routes to the origin 1:1 for two people', async () => {
    const opened = await call('POST', '/m/conversations', alice.headers, { userId: bob.userId });
    const dmId = ((await opened.json()) as { id: string }).id;
    const started = await call('POST', `/m/conversations/${dmId}/calls`, alice.headers, {
      media: 'voice',
    });
    const code = ((await started.json()) as { roomCode: string }).roomCode;
    await joinCall(alice, code);
    await joinCall(bob, code);
    const body = roomMessageResponseSchema.parse(await (await sendSub(alice, code)).json());
    expect(body.conversationId).toBe(dmId);
    await joinCall(carol, code);
    const third = roomMessageResponseSchema.parse(await (await sendSub(bob, code)).json());
    expect(third.conversationId).not.toBe(dmId);
  });

  it('is idempotent by clientId and conflicts on different content', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    const id = crypto.randomUUID();
    expect((await sendSub(alice, code, card(), id)).status).toBe(201);
    expect((await sendSub(alice, code, card(), id)).status).toBe(200);
    expect((await sendSub(alice, code, card('other'), id)).status).toBe(409);
    expect(await db.select().from(dmMessages)).toHaveLength(1);
  });

  it('rejects guests, non-participants, bad cards and respects the closed chat', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await joinCall(bob, code);
    const anon = await call(
      'POST',
      `/m/rooms/${code}/subtitles`,
      {},
      { clientId: crypto.randomUUID(), card: card() },
    );
    expect(anon.status).toBe(401);
    expect((await sendSub(carol, code)).status).toBe(403);
    expect((await sendSub(alice, 'ZZZZZZZZZZ')).status).toBe(404);
    expect((await sendSub(alice, code, { ...card(), lines: [] })).status).toBe(400);
    const big = {
      ...card(),
      lines: Array(20).fill({ speaker: 'A', source: null, text: 'a'.repeat(500), atMs: 0 }),
    };
    expect((await sendSub(alice, code, big)).status).toBe(400);
    await call('POST', `/rooms/${code}/chat`, alice.headers, { closed: true });
    expect((await sendSub(bob, code)).status).toBe(403);
    expect((await sendSub(alice, code)).status).toBe(201);
  });

  it('lets a former participant send after the call while the room is open', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    await joinCall(bob, code);
    await leaveCall(bob, code);
    await leaveCall(alice, code);
    expect((await sendSub(bob, code)).status).toBe(201);
    expect((await sendSub(carol, code)).status).toBe(403);
    const chats = await db.select().from(dmConversations).where(eq(dmConversations.kind, 'room'));
    expect(chats).toHaveLength(1);
  });

  it('limits to 6 per minute per account', async () => {
    const code = await newRoom(alice);
    await joinCall(alice, code);
    for (let i = 0; i < 6; i++) expect((await sendSub(alice, code)).status).toBe(201);
    expect((await sendSub(alice, code)).status).toBe(429);
  });
});
