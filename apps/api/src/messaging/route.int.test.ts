import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  conversationListResponseSchema,
  conversationSchema,
  dmMessageSchema,
  messagePageResponseSchema,
  startCallResponseSchema,
  syncResponseSchema,
  userSearchResponseSchema,
} from '@hostbridge/shared';
import { createApp } from '../app';
import { createDatabase } from '../db/client';
import { auditEvents, dmMessages, roomParticipants, rooms, users } from '../db/schema';
import { createLogger } from '../logger';
import { testDatabaseUrl } from '../test-db-setup';
import { FakeLiveKit, testConfig } from '../test-support';
import { purgeOldMessages } from './retention';

const { db, pool } = createDatabase(testDatabaseUrl(), { max: 4 });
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
  headers: Record<string, string>;
}

async function signUp(email: string, name: string): Promise<Session> {
  const res = await call(
    'POST',
    '/auth/register',
    {},
    {
      email,
      password: 'a-long-test-password-1',
      displayName: name,
    },
  );
  expect(res.status).toBe(201);
  const body = (await res.json()) as { accessToken: string; user: { id: string } };
  return { userId: body.user.id, headers: { authorization: `Bearer ${body.accessToken}` } };
}

async function open(from: Session, to: Session) {
  const res = await call('POST', '/m/conversations', from.headers, { userId: to.userId });
  expect([200, 201]).toContain(res.status);
  return conversationSchema.parse(await res.json());
}

const send = (s: Session, conversationId: string, text: string, clientId = crypto.randomUUID()) =>
  call('POST', `/m/conversations/${conversationId}/messages`, s.headers, { text, clientId });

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

describe('auth and headers', () => {
  it('needs a signed-in account and never caches', async () => {
    const res = await call('GET', '/m/me', {});
    expect(res.status).toBe(401);
    const ok = await call('GET', '/m/me', alice.headers);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('no-store');
    expect(await ok.json()).toEqual({ discoverable: true });
  });
});

describe('discoverability and search', () => {
  it('finds by name start or exact email and never shows an email', async () => {
    const byName = await call('GET', '/m/users?q=bo', alice.headers);
    const found = userSearchResponseSchema.parse(await byName.json());
    expect(found.users).toEqual([{ id: bob.userId, displayName: 'Bob Brown' }]);
    expect(JSON.stringify(found)).not.toContain('example.com');

    const byEmail = await call('GET', '/m/users?q=carol@example.com', alice.headers);
    expect(userSearchResponseSchema.parse(await byEmail.json()).users).toHaveLength(1);

    const middle = await call('GET', '/m/users?q=rown', alice.headers);
    expect(userSearchResponseSchema.parse(await middle.json()).users).toHaveLength(0);
    const wildcard = await call('GET', '/m/users?q=%25%25', alice.headers);
    expect(userSearchResponseSchema.parse(await wildcard.json()).users).toHaveLength(0);
    const short = await call('GET', '/m/users?q=b', alice.headers);
    expect(short.status).toBe(400);
  });

  it('hides opted-out people the same way as no match, but keeps old conversations', async () => {
    const conversation = await open(alice, bob);
    const off = await call('POST', '/m/me', bob.headers, { discoverable: false });
    expect(off.status).toBe(200);

    const hidden = await (await call('GET', '/m/users?q=Bob', alice.headers)).text();
    const none = await (await call('GET', '/m/users?q=Nobody', alice.headers)).text();
    expect(hidden).toBe(none);

    // Cannot start a new conversation with a hidden person ...
    const res = await call('POST', '/m/conversations', carol.headers, { userId: bob.userId });
    expect(res.status).toBe(404);
    // ... but the existing one still works both ways.
    expect((await send(alice, conversation.id, 'still here')).status).toBe(201);
    expect((await send(bob, conversation.id, 'me too')).status).toBe(201);
  });
});

describe('conversations', () => {
  it('opens once per pair from either side and refuses yourself or strangers', async () => {
    const first = await call('POST', '/m/conversations', alice.headers, { userId: bob.userId });
    expect(first.status).toBe(201);
    const a = conversationSchema.parse(await first.json());
    expect(a.peer).toEqual({ id: bob.userId, displayName: 'Bob Brown' });
    const second = await open(bob, alice);
    expect(second.id).toBe(a.id);
    expect(second.peer.id).toBe(alice.userId);

    const self = await call('POST', '/m/conversations', alice.headers, { userId: alice.userId });
    expect(self.status).toBe(400);
    const nobody = await call('POST', '/m/conversations', alice.headers, {
      userId: crypto.randomUUID(),
    });
    expect(nobody.status).toBe(404);
  });

  it('lists newest activity first with unread counts', async () => {
    const ab = await open(alice, bob);
    const ac = await open(alice, carol);
    await send(bob, ab.id, 'hi alice');
    await send(bob, ab.id, 'again');
    await send(carol, ac.id, 'hello');
    const list = conversationListResponseSchema.parse(
      await (await call('GET', '/m/conversations', alice.headers)).json(),
    );
    expect(list.conversations.map((c) => c.peer.displayName)).toEqual(['Carol Clark', 'Bob Brown']);
    expect(list.conversations.map((c) => c.unread)).toEqual([1, 2]);
    expect(list.conversations[1]?.lastMessage?.text).toBe('again');
    // The sender has nothing unread.
    const mine = conversationListResponseSchema.parse(
      await (await call('GET', '/m/conversations', bob.headers)).json(),
    );
    expect(mine.conversations[0]?.unread).toBe(0);
  });

  it('caps unread at 99 and clears it on read', async () => {
    const ab = await open(alice, bob);
    await db.insert(dmMessages).values(
      Array.from({ length: 120 }, () => ({
        conversationId: ab.id,
        senderId: bob.userId,
        kind: 'text',
        body: 'x',
        clientId: crypto.randomUUID(),
      })),
    );
    const list = async () =>
      conversationListResponseSchema.parse(
        await (await call('GET', '/m/conversations', alice.headers)).json(),
      ).conversations[0];
    expect((await list())?.unread).toBe(99);

    const page = messagePageResponseSchema.parse(
      await (await call('GET', `/m/conversations/${ab.id}/messages?limit=1`, alice.headers)).json(),
    );
    const newest = page.messages[0]?.id ?? '0';
    // Claiming to have read the future does not hide later messages.
    const read = await call('POST', `/m/conversations/${ab.id}/read`, alice.headers, {
      lastReadId: '999999999999',
    });
    expect(read.status).toBe(204);
    expect((await list())?.unread).toBe(0);
    await send(bob, ab.id, 'new one');
    expect((await list())?.unread).toBe(1);
    expect(BigInt(newest)).toBeGreaterThan(0n);
  });
});

describe('messages', () => {
  it('answers 404 to people who are not members, for every conversation route', async () => {
    const ab = await open(alice, bob);
    await send(alice, ab.id, 'private');
    const base = `/m/conversations/${ab.id}`;
    const stranger = carol.headers;
    expect((await call('GET', `${base}/messages`, stranger)).status).toBe(404);
    expect((await send(carol, ab.id, 'hi')).status).toBe(404);
    expect((await call('POST', `${base}/read`, stranger, { lastReadId: '1' })).status).toBe(404);
    expect((await call('POST', `${base}/calls`, stranger, { media: 'voice' })).status).toBe(404);
    expect((await call('GET', '/m/conversations/not-a-uuid/messages', alice.headers)).status).toBe(
      404,
    );
  });

  it('is idempotent by clientId and rejects reuse for other text', async () => {
    const ab = await open(alice, bob);
    const clientId = crypto.randomUUID();
    const first = await send(alice, ab.id, '  hello \u200b', clientId);
    expect(first.status).toBe(201);
    const m1 = dmMessageSchema.parse(await first.json());
    expect(m1.text).toBe('hello');
    const again = await send(alice, ab.id, 'hello', clientId);
    expect(again.status).toBe(200);
    expect(dmMessageSchema.parse(await again.json()).id).toBe(m1.id);
    expect((await send(alice, ab.id, 'different', clientId)).status).toBe(409);
    const stored = await db.select().from(dmMessages);
    expect(stored).toHaveLength(1);
  });

  it('validates text and body size', async () => {
    const ab = await open(alice, bob);
    expect((await send(alice, ab.id, '   ')).status).toBe(400);
    expect((await send(alice, ab.id, 'a'.repeat(2001))).status).toBe(400);
    expect((await send(alice, ab.id, 'a'.repeat(2000))).status).toBe(201);
    expect((await send(alice, ab.id, 'a'.repeat(9000))).status).toBe(413);
    const formatted = '# Plan\n\n- **one**\n    - two\n\n```js\nlet a;\n```';
    expect((await (await send(alice, ab.id, formatted)).json()) as object).toMatchObject({
      text: formatted,
    });
    expect((await send(alice, ab.id, '\u0915'.repeat(2000))).status).toBe(201);
  });

  it('pages newest first with a before cursor', async () => {
    const ab = await open(alice, bob);
    for (let i = 1; i <= 7; i += 1) await send(alice, ab.id, `m${i}`);
    const get = async (query: string) =>
      messagePageResponseSchema.parse(
        await (await call('GET', `/m/conversations/${ab.id}/messages${query}`, bob.headers)).json(),
      );
    const p1 = await get('?limit=3');
    expect(p1.messages.map((m) => m.text)).toEqual(['m7', 'm6', 'm5']);
    expect(p1.nextBefore).not.toBeNull();
    const p2 = await get(`?limit=3&before=${p1.nextBefore}`);
    expect(p2.messages.map((m) => m.text)).toEqual(['m4', 'm3', 'm2']);
    const p3 = await get(`?limit=3&before=${p2.nextBefore}`);
    expect(p3.messages.map((m) => m.text)).toEqual(['m1']);
    expect(p3.nextBefore).toBeNull();
    const bad = await call('GET', `/m/conversations/${ab.id}/messages?limit=51`, bob.headers);
    expect(bad.status).toBe(400);
  });
});

describe('calls', () => {
  const startCall = (who: Session, id: string, media: 'voice' | 'video' = 'voice') =>
    call('POST', `/m/conversations/${id}/calls`, who.headers, { media });

  it('joins the live call when the other side calls at the same time', async () => {
    const ab = await open(alice, bob);
    const first = await startCall(alice, ab.id, 'video');
    expect(first.status).toBe(201);
    const a = startCallResponseSchema.parse(await first.json());
    const second = await startCall(bob, ab.id, 'voice');
    expect(second.status).toBe(200);
    const b = startCallResponseSchema.parse(await second.json());
    expect(b.roomCode).toBe(a.roomCode);
    expect(b.joined).toBe(true);
    expect(b.message.id).toBe(a.message.id);
    expect(b.message.callMedia).toBe('video');
    expect(await db.select().from(rooms)).toHaveLength(1);
    expect(await db.select().from(dmMessages)).toHaveLength(1);
    const token = await call('POST', `/rooms/${a.roomCode}/token`, bob.headers, {
      displayName: 'Bob',
    });
    expect(token.status).toBe(200);
  });

  it('serializes parallel calls from both sides into one room', async () => {
    const ab = await open(alice, bob);
    const results = await Promise.all([
      startCall(alice, ab.id),
      startCall(bob, ab.id),
      startCall(alice, ab.id),
      startCall(bob, ab.id),
    ]);
    const bodies = await Promise.all(
      results.map(async (r) => startCallResponseSchema.parse(await r.json())),
    );
    expect(new Set(bodies.map((x) => x.roomCode)).size).toBe(1);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await db.select().from(rooms)).toHaveLength(1);
    expect(await db.select().from(dmMessages)).toHaveLength(1);
  });

  it('reuses the empty room after the ring window passed unanswered, with a new card', async () => {
    const ab = await open(alice, bob);
    const a = startCallResponseSchema.parse(await (await startCall(alice, ab.id)).json());
    await db
      .update(dmMessages)
      .set({ createdAt: new Date(Date.now() - 120 * 1000) })
      .where(eq(dmMessages.roomCode, a.roomCode));
    const res = await startCall(bob, ab.id);
    expect(res.status).toBe(201);
    const b = startCallResponseSchema.parse(await res.json());
    expect(b.roomCode).toBe(a.roomCode);
    expect(b.message.id).not.toBe(a.message.id);
    expect(await db.select().from(rooms)).toHaveLength(1);
    expect(await db.select().from(dmMessages)).toHaveLength(2);
  });

  it('keeps joining an answered call past the ring window, and starts fresh after it ended', async () => {
    const ab = await open(alice, bob);
    const a = startCallResponseSchema.parse(await (await startCall(alice, ab.id)).json());
    await db
      .update(dmMessages)
      .set({ createdAt: new Date(Date.now() - 600 * 1000) })
      .where(eq(dmMessages.roomCode, a.roomCode));
    await db
      .update(rooms)
      .set({ answeredAt: new Date(Date.now() - 500 * 1000) })
      .where(eq(rooms.code, a.roomCode));
    const joined = await startCall(bob, ab.id);
    expect(joined.status).toBe(200);
    expect(startCallResponseSchema.parse(await joined.json()).roomCode).toBe(a.roomCode);

    await db.update(rooms).set({ callEndedAt: new Date() }).where(eq(rooms.code, a.roomCode));
    const fresh = await startCall(bob, ab.id);
    expect(fresh.status).toBe(201);
    expect(startCallResponseSchema.parse(await fresh.json()).roomCode).toBe(a.roomCode);
    expect(await db.select().from(rooms)).toHaveLength(1);
  });

  it('wakes a waiting sync within about a second when a call invitation arrives', async () => {
    const ab = await open(alice, bob);
    const started = Date.now();
    const waiting = call('GET', '/m/sync?after=0&wait=20', bob.headers);
    setTimeout(() => void startCall(alice, ab.id), 200);
    const body = syncResponseSchema.parse(await (await waiting).json());
    expect(body.messages.some((m) => m.kind === 'call_invite')).toBe(true);
    expect(Date.now() - started).toBeLessThan(1800);
  });

  it('creates a room and an invitation, and reuses it on a quick second tap', async () => {
    const ab = await open(alice, bob);
    const res = await call('POST', `/m/conversations/${ab.id}/calls`, alice.headers, {
      media: 'video',
    });
    expect(res.status).toBe(201);
    const body = startCallResponseSchema.parse(await res.json());
    expect(body.message.kind).toBe('call_invite');
    expect(body.message.callMedia).toBe('video');
    expect(body.message.roomCode).toBe(body.roomCode);
    expect(livekit.rooms.has(body.roomCode)).toBe(true);
    const [room] = await db.select().from(rooms).where(eq(rooms.code, body.roomCode));
    expect(room?.ownerId).toBe(alice.userId);
    const events = await db.select().from(auditEvents).where(eq(auditEvents.event, 'room_create'));
    expect(events).toHaveLength(1);

    const again = await call('POST', `/m/conversations/${ab.id}/calls`, alice.headers, {
      media: 'voice',
    });
    expect(again.status).toBe(200);
    expect(startCallResponseSchema.parse(await again.json()).roomCode).toBe(body.roomCode);
    expect(await db.select().from(rooms)).toHaveLength(1);

    // Bob sees it as the last message and as unread.
    const list = conversationListResponseSchema.parse(
      await (await call('GET', '/m/conversations', bob.headers)).json(),
    );
    expect(list.conversations[0]?.lastMessage?.kind).toBe('call_invite');
    expect(list.conversations[0]?.unread).toBe(1);
  });

  it('does not count chat rooms toward the limit, and manual rooms still do', async () => {
    const ab = await open(alice, bob);
    const ac = await open(alice, carol);
    const bc = await open(bob, carol);
    // Three chat rooms (one per conversation) for alice, then three manual rooms: all allowed.
    for (const id of [ab.id, ac.id]) expect((await startCall(alice, id)).status).toBe(201);
    expect((await startCall(alice, bc.id)).status).toBe(404);
    for (let i = 0; i < config.limits.maxOpenRoomsPerAccount; i += 1) {
      expect((await call('POST', '/rooms', alice.headers)).status).toBe(201);
    }
    const refused = await call('POST', '/rooms', alice.headers);
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      'too_many_open',
    );
    // A chat call is never refused by the manual limit, new conversation included.
    const ad = await signUp('dave@example.com', 'Dave Dunn');
    const aD = await open(alice, ad);
    expect((await startCall(alice, aD.id)).status).toBe(201);
    expect(await db.select().from(rooms)).toHaveLength(6);
  });

  it('three consecutive calls share one room, with three cards keeping their own duration', async () => {
    const ab = await open(alice, bob);
    const codes = new Set<string>();
    const ids: string[] = [];
    const base = Date.now() - 3600 * 1000;
    for (let i = 0; i < 3; i += 1) {
      const res = await startCall(i % 2 ? bob : alice, ab.id);
      expect(res.status).toBe(201);
      const body = startCallResponseSchema.parse(await res.json());
      codes.add(body.roomCode);
      ids.push(body.message.id);
      const [room] = await db.select().from(rooms).where(eq(rooms.code, body.roomCode));
      const start = new Date(base + i * 1200 * 1000);
      await db
        .update(dmMessages)
        .set({ createdAt: start })
        .where(eq(dmMessages.id, BigInt(body.message.id)));
      if (i < 2 && room) {
        // Call i: alice and bob connected for (i + 1) minutes, then everyone left.
        for (const [n, who] of [alice, bob].entries()) {
          await db.insert(roomParticipants).values({
            roomId: room.id,
            userId: who.userId,
            identity: `user:${who.userId}`,
            displayName: `p${n}`,
            joinedAt: new Date(start.getTime() + 5000),
            connectedAt: new Date(start.getTime() + 5000),
            leftAt: new Date(start.getTime() + (i + 1) * 60000 + 5000),
          });
        }
        await db
          .update(rooms)
          .set({
            answeredAt: new Date(start.getTime() + 5000),
            callEndedAt: new Date(start.getTime() + (i + 1) * 60000 + 5000),
          })
          .where(eq(rooms.id, room.id));
      }
    }
    expect(codes.size).toBe(1);
    expect(await db.select().from(rooms)).toHaveLength(1);
    // The next call's reset cleared the room state: the newest card is not answered.
    const page = messagePageResponseSchema.parse(
      await (await call('GET', `/m/conversations/${ab.id}/messages`, alice.headers)).json(),
    );
    const byId = new Map(page.messages.map((m) => [m.id, m]));
    expect(byId.get(ids[0] ?? '')?.call?.durationSeconds).toBe(60);
    expect(byId.get(ids[1] ?? '')?.call?.durationSeconds).toBe(120);
  });

  it('shows the live state of the newest call only on the latest card', async () => {
    const ab = await open(alice, bob);
    const a = startCallResponseSchema.parse(await (await startCall(alice, ab.id)).json());
    await db
      .update(rooms)
      .set({ answeredAt: new Date(Date.now() - 9000), callEndedAt: new Date() });
    const b = startCallResponseSchema.parse(await (await startCall(bob, ab.id)).json());
    expect(b.roomCode).toBe(a.roomCode);
    expect(b.message.call?.answeredAt).toBeNull();
    const [room] = await db.select().from(rooms);
    expect(room?.answeredAt).toBeNull();
    expect(room?.callEndedAt).toBeNull();
  });

  it('does not reuse a locked room or one about to expire; ended rooms get a new room', async () => {
    const ab = await open(alice, bob);
    const ageInvites = () =>
      db.update(dmMessages).set({ createdAt: new Date(Date.now() - 120 * 1000) });
    const a = startCallResponseSchema.parse(await (await startCall(alice, ab.id)).json());
    await ageInvites();
    await db.update(rooms).set({ locked: true });
    const afterLock = startCallResponseSchema.parse(await (await startCall(bob, ab.id)).json());
    expect(afterLock.roomCode).not.toBe(a.roomCode);

    await ageInvites();
    await db.update(rooms).set({ locked: false });
    await db
      .update(rooms)
      .set({ expiresAt: new Date(Date.now() + 2 * 60 * 1000) })
      .where(eq(rooms.code, afterLock.roomCode));
    const afterMargin = startCallResponseSchema.parse(await (await startCall(bob, ab.id)).json());
    expect(afterMargin.roomCode).not.toBe(afterLock.roomCode);

    await ageInvites();
    await db.update(rooms).set({ endedAt: new Date() });
    const afterEnd = startCallResponseSchema.parse(await (await startCall(alice, ab.id)).json());
    expect(afterEnd.roomCode).not.toBe(afterMargin.roomCode);
    expect(await db.select().from(rooms)).toHaveLength(4);
  });

  it('keeps one room for parallel calls after the first call ended', async () => {
    const ab = await open(alice, bob);
    const a = startCallResponseSchema.parse(await (await startCall(alice, ab.id)).json());
    await db
      .update(dmMessages)
      .set({ createdAt: new Date(Date.now() - 120 * 1000) })
      .where(eq(dmMessages.roomCode, a.roomCode));
    const results = await Promise.all([startCall(alice, ab.id), startCall(bob, ab.id)]);
    const bodies = await Promise.all(
      results.map(async (r) => startCallResponseSchema.parse(await r.json())),
    );
    expect(new Set(bodies.map((x) => x.roomCode))).toEqual(new Set([a.roomCode]));
    expect(await db.select().from(rooms)).toHaveLength(1);
    expect(await db.select().from(dmMessages)).toHaveLength(2);
  });
});

describe('delete for everyone', () => {
  const del = (s: Session, conversationId: string, id: string) =>
    call('DELETE', `/m/conversations/${conversationId}/messages/${id}`, s.headers);

  it('turns the sender own message into a tombstone; others see it on sync and in pages', async () => {
    const ab = await open(alice, bob);
    const sent = dmMessageSchema.parse(await (await send(alice, ab.id, 'secret')).json());
    const first = syncResponseSchema.parse(
      await (await call('GET', '/m/sync?after=0', bob.headers)).json(),
    );
    const startRev = first.deletedCursor ?? '0';

    const res = await del(alice, ab.id, sent.id);
    expect(res.status).toBe(200);
    const tomb = dmMessageSchema.parse(await res.json());
    expect(tomb).toMatchObject({ id: sent.id, deleted: true, text: null, kind: 'text' });
    const [row] = await db
      .select()
      .from(dmMessages)
      .where(eq(dmMessages.id, BigInt(sent.id)));
    expect(row?.body).toBeNull();
    expect(row?.deletedAt).not.toBeNull();
    // Deleting again returns the same tombstone.
    expect((await del(alice, ab.id, sent.id)).status).toBe(200);

    // The id did not change, so the message cursor misses it; the delete cursor does not.
    const sync = syncResponseSchema.parse(
      await (
        await call('GET', `/m/sync?after=${first.cursor}&deletedAfter=${startRev}`, bob.headers)
      ).json(),
    );
    expect(sync.messages).toHaveLength(0);
    expect(sync.deletedMessages?.map((m) => [m.id, m.deleted, m.text])).toEqual([
      [sent.id, true, null],
    ]);
    expect(sync.conversations.map((c) => c.id)).toEqual([ab.id]);
    const again = syncResponseSchema.parse(
      await (
        await call(
          'GET',
          `/m/sync?after=${sync.cursor}&deletedAfter=${sync.deletedCursor ?? '0'}`,
          bob.headers,
        )
      ).json(),
    );
    expect(again.deletedMessages).toHaveLength(0);

    const pageRes = messagePageResponseSchema.parse(
      await (await call('GET', `/m/conversations/${ab.id}/messages`, bob.headers)).json(),
    );
    expect(pageRes.messages[0]).toMatchObject({ deleted: true, text: null });
  });

  it('clears a subtitle card too, and refuses other people, call cards and bad ids', async () => {
    const ab = await open(alice, bob);
    const card = {
      lines: [{ speaker: 'Ann', source: null, text: 'hi', atMs: 0 }],
      startedAt: new Date().toISOString(),
    };
    const cardRes = await call('POST', `/m/conversations/${ab.id}/subtitles`, alice.headers, {
      clientId: crypto.randomUUID(),
      card,
    });
    const cardMsg = dmMessageSchema.parse(await cardRes.json());
    const text = dmMessageSchema.parse(await (await send(alice, ab.id, 'mine')).json());

    expect((await del(bob, ab.id, text.id)).status).toBe(403);
    expect((await del(carol, ab.id, text.id)).status).toBe(404);
    expect((await del(alice, ab.id, '999999')).status).toBe(404);
    expect((await del(alice, ab.id, 'abc')).status).toBe(400);

    const gone = dmMessageSchema.parse(await (await del(alice, ab.id, cardMsg.id)).json());
    expect(gone).toMatchObject({ kind: 'subtitle', deleted: true, subtitle: null, text: null });

    const started = await call('POST', `/m/conversations/${ab.id}/calls`, alice.headers, {
      media: 'voice',
    });
    const invite = startCallResponseSchema.parse(await started.json()).message;
    expect((await del(alice, ab.id, invite.id)).status).toBe(403);
  });

  it('shares the send rate limit', async () => {
    const ab = await open(alice, bob);
    for (let i = 0; i < 30; i++) await send(alice, ab.id, `m${i}`);
    expect((await del(alice, ab.id, '1')).status).toBe(429);
  });
});

describe('sync', () => {
  it('returns new messages across conversations and a cursor', async () => {
    const ab = await open(alice, bob);
    const ac = await open(alice, carol);
    await send(bob, ab.id, 'one');
    await send(carol, ac.id, 'two');
    const first = syncResponseSchema.parse(
      await (await call('GET', '/m/sync?after=0', alice.headers)).json(),
    );
    expect(first.messages.map((m) => m.text)).toEqual(['one', 'two']);
    expect(first.conversations).toHaveLength(2);
    expect(first.hasMore).toBe(false);
    const next = syncResponseSchema.parse(
      await (await call('GET', `/m/sync?after=${first.cursor}`, alice.headers)).json(),
    );
    expect(next.messages).toHaveLength(0);
    expect(next.cursor).toBe(first.cursor);
    // Someone else's conversation never shows.
    const other = syncResponseSchema.parse(
      await (await call('GET', '/m/sync?after=0', carol.headers)).json(),
    );
    expect(other.messages.map((m) => m.text)).toEqual(['two']);
  });

  it('says who is online, but only among the people you have a chat with', async () => {
    const ab = await open(alice, bob);
    const online = async (who: Session) =>
      syncResponseSchema.parse(await (await call('GET', '/m/sync?after=0', who.headers)).json())
        .onlineUserIds;
    expect(await online(alice)).toEqual([]); // nobody else has asked for messages yet
    expect(await online(carol)).toEqual([]);
    // Alice only opened the chat: that alone must not let her watch Bob.
    expect(await online(bob)).toEqual([]);
    const hi = dmMessageSchema.parse(await (await send(alice, ab.id, 'hi')).json());
    expect(await online(alice)).toEqual([]);
    expect(await online(bob)).toEqual([alice.userId]); // she wrote to him
    await call('POST', `/m/conversations/${ab.id}/read`, bob.headers, { lastReadId: hi.id });
    expect(await online(alice)).toEqual([bob.userId]); // he read it; Carol is online, but a stranger
  });

  it('tells the sender when a message arrived and when it was read', async () => {
    const ab = await open(alice, bob);
    const sync = async (who: Session, query = 'after=0') =>
      syncResponseSchema.parse(await (await call('GET', `/m/sync?${query}`, who.headers)).json());
    const sent = dmMessageSchema.parse(await (await send(alice, ab.id, 'hi')).json());
    const first = await sync(alice);
    expect(first.receipts).toEqual([{ conversationId: ab.id, deliveredId: '0', readId: '0' }]);

    // Receiving is not proof yet; asking for what comes after it is.
    await sync(bob);
    expect((await sync(alice)).receipts?.[0]?.deliveredId).toBe('0');
    await sync(bob, `after=${sent.id}`);
    const arrived = await sync(alice, `after=0&receipts=${first.receiptsTag}`);
    expect(arrived.receipts?.[0]).toMatchObject({ deliveredId: sent.id, readId: '0' });

    await call('POST', `/m/conversations/${ab.id}/read`, bob.headers, { lastReadId: sent.id });
    const read = await sync(alice, `after=0&receipts=${arrived.receiptsTag}`);
    expect(read.receipts?.[0]).toMatchObject({ deliveredId: sent.id, readId: sent.id });
    // Nothing new: not sent again. A stranger learns nothing.
    expect((await sync(alice, `after=0&receipts=${read.receiptsTag}`)).receipts).toBeUndefined();
    expect((await sync(carol)).receipts).toEqual([]);

    // Bob's app has newer messages of another chat: Alice is not told.
    const bc = await open(bob, carol);
    const other = dmMessageSchema.parse(await (await send(carol, bc.id, 'psst')).json());
    await sync(bob, `after=${other.id}`);
    expect((await sync(alice)).receipts?.[0]?.deliveredId).toBe(sent.id);
  });

  it('never marks messages of the future as arrived', async () => {
    const ab = await open(alice, bob);
    await call('GET', '/m/sync?after=9223372036854775807', bob.headers);
    const later = dmMessageSchema.parse(await (await send(alice, ab.id, 'later')).json());
    const { receipts } = syncResponseSchema.parse(
      await (await call('GET', '/m/sync?after=0', alice.headers)).json(),
    );
    expect(BigInt(receipts?.[0]?.deliveredId ?? '0')).toBeLessThan(BigInt(later.id));
  });

  it('long-polls until a message arrives', async () => {
    const ab = await open(alice, bob);
    const started = Date.now();
    const waiting = call('GET', '/m/sync?after=0&wait=10', alice.headers);
    setTimeout(() => void send(bob, ab.id, 'late'), 700);
    const body = syncResponseSchema.parse(await (await waiting).json());
    expect(body.messages.map((m) => m.text)).toEqual(['late']);
    expect(Date.now() - started).toBeLessThan(6000);
  });

  it('stops waiting when the request is aborted', async () => {
    const controller = new AbortController();
    const started = Date.now();
    const pending = app.request('/m/sync?after=0&wait=20', {
      headers: alice.headers,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 300);
    await Promise.resolve(pending).catch(() => undefined);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe('rate limits, retention and cascade', () => {
  it('limits sending to 30 a minute per account', async () => {
    const ab = await open(alice, bob);
    let last = 0;
    for (let i = 0; i < 31; i += 1) last = (await send(alice, ab.id, `m${i}`)).status;
    expect(last).toBe(429);
    // Another account is not affected.
    expect((await send(bob, ab.id, 'still fine')).status).toBe(201);
  });

  it('purges messages past retention', async () => {
    const ab = await open(alice, bob);
    await send(alice, ab.id, 'old');
    await send(alice, ab.id, 'new');
    await db
      .update(dmMessages)
      .set({ createdAt: new Date(Date.now() - 400 * 24 * 3600 * 1000) })
      .where(eq(dmMessages.body, 'old'));
    expect(await purgeOldMessages(db, 365)).toBe(1);
    expect((await db.select().from(dmMessages)).map((m) => m.body)).toEqual(['new']);
  });

  it('removes conversations and messages when an account is deleted', async () => {
    const ab = await open(alice, bob);
    await send(alice, ab.id, 'bye');
    await db.delete(users).where(eq(users.id, bob.userId));
    expect(await db.select().from(dmMessages)).toHaveLength(0);
    const list = conversationListResponseSchema.parse(
      await (await call('GET', '/m/conversations', alice.headers)).json(),
    );
    expect(list.conversations).toHaveLength(0);
  });
});
