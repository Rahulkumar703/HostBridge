import { createHash } from 'node:crypto';
import { AccessToken, TokenVerifier } from 'livekit-server-sdk';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  apiErrorSchema,
  ROOM_MAX_PARTICIPANTS,
  TOKEN_TTL_SECONDS,
  tokenResponseSchema,
} from '@hostbridge/shared';
import { createApp } from '../app';
import { createDatabase } from '../db/client';
import { auditEvents, roomParticipants, rooms } from '../db/schema';
import { createLogger } from '../logger';
import { testDatabaseUrl } from '../test-db-setup';
import { FakeLiveKit, TEST_SECRET, testConfig } from '../test-support';
import { ROOM_RATE_RULES } from './rooms';

const { db, pool } = createDatabase(testDatabaseUrl(), { max: 3 });
const config = testConfig({ databaseUrl: testDatabaseUrl() });
let livekit = new FakeLiveKit();
let app = build(config);

function build(cfg: typeof config) {
  return createApp(cfg, { db, logger: createLogger('silent'), livekit });
}

function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

interface Session {
  userId: string;
  headers: Record<string, string>;
}

async function signUp(email: string, name = 'Owner'): Promise<Session> {
  const res = await call('POST', '/auth/register', {
    email,
    password: 'a-long-test-password-1',
    displayName: name,
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { accessToken: string; user: { id: string } };
  return { userId: body.user.id, headers: { authorization: `Bearer ${body.accessToken}` } };
}

async function newRoom(owner: Session): Promise<string> {
  const res = await call('POST', '/rooms', undefined, owner.headers);
  expect(res.status).toBe(201);
  return ((await res.json()) as { code: string }).code;
}

function payloadOf(token: string): Record<string, unknown> {
  const part = token.split('.')[1] ?? '';
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
}

async function guestToken(code: string, displayName = 'Guest') {
  const res = await call('POST', `/rooms/${code}/token`, { displayName });
  return { res, body: res.status === 200 ? tokenResponseSchema.parse(await res.json()) : null };
}

beforeEach(async () => {
  await db.execute(
    sql`truncate table audit_events, refresh_sessions, room_participants, rooms, rate_limits, users cascade`,
  );
  livekit = new FakeLiveKit();
  app = build(config);
});

afterAll(async () => {
  await pool.end();
});

describe('POST /rooms', () => {
  it('needs an account', async () => {
    expect((await call('POST', '/rooms')).status).toBe(401);
  });

  it('creates an open room with a 10-character code, expiring in 24 hours, never cached', async () => {
    const owner = await signUp('o@example.com');
    const res = await call('POST', '/rooms', undefined, owner.headers);
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { code: string; expiresAt: string };
    expect(body.code).toMatch(/^[2-9A-HJKMNP-Z]{10}$/);
    const hours = (Date.parse(body.expiresAt) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);
    expect(livekit.rooms.has(body.code)).toBe(true);
  });

  it('limits open rooms per account, and ending one frees a place', async () => {
    const owner = await signUp('o@example.com');
    const codes = [await newRoom(owner), await newRoom(owner), await newRoom(owner)];
    expect((await call('POST', '/rooms', undefined, owner.headers)).status).toBe(403);
    expect((await call('POST', `/rooms/${codes[0]}/end`, undefined, owner.headers)).status).toBe(
      204,
    );
    expect((await call('POST', '/rooms', undefined, owner.headers)).status).toBe(201);
  });

  it('limits rooms per account per day', async () => {
    const capped = build({
      ...config,
      limits: { ...config.limits, maxOpenRoomsPerAccount: 50, maxRoomsPerAccountPerDay: 2 },
    });
    const owner = await signUp('o@example.com');
    const make = () => capped.request('/rooms', { method: 'POST', headers: owner.headers });
    expect((await make()).status).toBe(201);
    expect((await make()).status).toBe(201);
    expect((await make()).status).toBe(403);
  });

  it('writes an audit event', async () => {
    const owner = await signUp('o@example.com');
    await newRoom(owner);
    const events = await db.select().from(auditEvents).where(eq(auditEvents.event, 'room_create'));
    expect(events).toHaveLength(1);
  });
});

describe('GET /rooms', () => {
  it('needs an account', async () => {
    expect((await call('GET', '/rooms')).status).toBe(401);
  });

  it("lists only the caller's open rooms, newest first, never cached", async () => {
    const owner = await signUp('o@example.com');
    const other = await signUp('x@example.com');
    const first = await newRoom(owner);
    const second = await newRoom(owner);
    await newRoom(other);
    await db
      .update(rooms)
      .set({ createdAt: new Date(Date.now() - 60_000) })
      .where(eq(rooms.code, first));
    const res = await call('GET', '/rooms', undefined, owner.headers);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { code: string; expiresAt: string; createdAt: string }[];
    expect(body.map((room) => room.code)).toEqual([second, first]);
    expect(Object.keys(body[0] ?? {}).sort()).toEqual(['code', 'createdAt', 'expiresAt']);
    const others = await call('GET', '/rooms', undefined, other.headers);
    expect(((await others.json()) as unknown[]).length).toBe(1);
  });

  it('leaves out ended and expired rooms', async () => {
    const owner = await signUp('o@example.com');
    const open = await newRoom(owner);
    const ended = await newRoom(owner);
    const expired = await newRoom(owner);
    await call('POST', `/rooms/${ended}/end`, undefined, owner.headers);
    await db
      .update(rooms)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(rooms.code, expired));
    const res = await call('GET', '/rooms', undefined, owner.headers);
    expect(((await res.json()) as { code: string }[]).map((room) => room.code)).toEqual([open]);
  });

  it('limits attempts per address', async () => {
    const owner = await signUp('o@example.com');
    let last = 0;
    for (let i = 0; i <= ROOM_RATE_RULES.OWNER_PER_ADDRESS.limit; i += 1) {
      last = (await call('GET', '/rooms', undefined, owner.headers)).status;
    }
    expect(last).toBe(429);
  });
});

describe('POST /rooms/:code/token', () => {
  it('gives a guest a room-scoped token with minimal grants (SEC-09)', async () => {
    const code = await newRoom(await signUp('o@example.com'));
    const { res, body } = await guestToken(code, '  Guest  ');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(body?.url).toBe(config.livekit.url);
    const payload = payloadOf(body?.token ?? '');
    const video = payload['video'] as Record<string, unknown>;
    expect(video['room']).toBe(code);
    expect(video['roomJoin']).toBe(true);
    expect(video['canPublishData']).toBe(false);
    expect(video['canPublishSources']).toEqual(['microphone', 'camera', 'screen_share']);
    for (const forbidden of ['roomAdmin', 'roomCreate', 'roomList', 'roomRecord']) {
      expect(video[forbidden] ?? false).toBe(false);
    }
    expect(payload['name']).toBe('Guest');
    expect(payload['sub']).toMatch(/^guest:[0-9a-f-]{36}$/);
    const exp = payload['exp'] as number;
    expect(exp - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(TOKEN_TTL_SECONDS + 5);
    await expect(
      new TokenVerifier(config.livekit.apiKey, TEST_SECRET).verify(body?.token ?? ''),
    ).resolves.toBeTruthy();
    expect(JSON.stringify(body)).not.toContain(TEST_SECRET);
  });

  it('uses the account identity and name for a signed-in person', async () => {
    const owner = await signUp('o@example.com', 'Real Name');
    const code = await newRoom(owner);
    const res = await call(
      'POST',
      `/rooms/${code}/token`,
      { displayName: 'Ignored' },
      owner.headers,
    );
    const payload = payloadOf(tokenResponseSchema.parse(await res.json()).token);
    expect(payload['sub']).toBe(`user:${owner.userId}`);
    expect(payload['name']).toBe('Real Name');
  });

  it('refuses a bad access token instead of treating the person as a guest', async () => {
    const code = await newRoom(await signUp('o@example.com'));
    const res = await call(
      'POST',
      `/rooms/${code}/token`,
      { displayName: 'X' },
      {
        authorization: 'Bearer nope',
      },
    );
    expect(res.status).toBe(401);
  });

  it('refuses unknown, ended and expired rooms with the same answer', async () => {
    const owner = await signUp('o@example.com');
    const ended = await newRoom(owner);
    await call('POST', `/rooms/${ended}/end`, undefined, owner.headers);
    const expired = await newRoom(owner);
    await db
      .update(rooms)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(rooms.code, expired));
    const answers = [];
    for (const code of ['ABCDEFGHJK', ended, expired]) {
      const { res } = await guestToken(code);
      expect(res.status).toBe(404);
      answers.push(await res.json());
    }
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });

  it('refuses the 9th person but lets a present person get a fresh token', async () => {
    const code = await newRoom(await signUp('o@example.com'));
    for (let i = 0; i < ROOM_MAX_PARTICIPANTS; i += 1) {
      livekit.join(code, `guest:00000000-0000-0000-0000-00000000000${i}`);
    }
    const full = await guestToken(code);
    expect(full.res.status).toBe(409);
    livekit.removeParticipant(code, 'guest:00000000-0000-0000-0000-000000000000').catch(() => {});
    expect((await guestToken(code)).res.status).toBe(200);
  });

  it('records the join and audits it', async () => {
    const code = await newRoom(await signUp('o@example.com'));
    await guestToken(code, 'Guest');
    const rows = await db.select().from(roomParticipants);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId).toBeNull();
    const events = await db.select().from(auditEvents).where(eq(auditEvents.event, 'room_join'));
    expect(events).toHaveLength(1);
  });

  it('limits attempts per address (code guessing)', async () => {
    let last = 0;
    for (let i = 0; i <= ROOM_RATE_RULES.TOKEN_PER_ADDRESS.limit; i += 1) {
      last = (await guestToken('ABCDEFGHJK')).res.status;
    }
    expect(last).toBe(429);
  });

  it.each([
    ['too short', 'ABC'],
    ['lower case', 'abcdefghjk'],
    ['look-alike characters', '0123456789'],
    ['markup', '%3Cscript%3Ealert(1)%3C%2Fscript%3E'],
  ])('rejects a room code that is %s, without echoing it', async (_name, code) => {
    const res = await call('POST', `/rooms/${code}/token`, { displayName: 'Rahul' });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(apiErrorSchema.parse(JSON.parse(text)).error.code).toBe('invalid_request');
    expect(text.toLowerCase()).not.toContain('script');
  });

  it.each([
    ['not JSON', '{'],
    ['an array', '[]'],
    ['no name', '{}'],
    ['empty name', { displayName: '' }],
    ['name too long', { displayName: 'x'.repeat(41) }],
    ['name with a control character', { displayName: 'bad\u0007name' }],
    ['name that could impersonate (direction override)', { displayName: 'evil‮txt' }],
  ])('rejects a request body that is %s', async (_name, body) => {
    const res = await call('POST', '/rooms/ABCDEFGHJK/token', body);
    expect(res.status).toBe(400);
  });

  it('rejects an oversized body that has no Content-Length (streamed in chunks)', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(512));
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ < 8) controller.enqueue(chunk);
        else controller.close();
      },
    });
    const res = await app.request('/rooms/ABCDEFGHJK/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: stream,
      duplex: 'half',
    } as RequestInit);
    expect(res.status).toBe(413);
  });
});

describe('owner controls', () => {
  async function roomWithGuest() {
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    const { body } = await guestToken(code, 'Guest');
    const identity = payloadOf(body?.token ?? '')['sub'] as string;
    livekit.join(code, identity, 'Guest');
    return { owner, code, identity };
  }

  it('lists participants for the owner only', async () => {
    const { owner, code, identity } = await roomWithGuest();
    const res = await call('GET', `/rooms/${code}/participants`, undefined, owner.headers);
    expect(await res.json()).toEqual({ participants: [{ identity, name: 'Guest' }] });
    const other = await signUp('x@example.com');
    expect(
      (await call('GET', `/rooms/${code}/participants`, undefined, other.headers)).status,
    ).toBe(404);
    expect((await call('GET', `/rooms/${code}/participants`)).status).toBe(401);
  });

  it('removes a participant, kicks them, and refuses a signed-in person back in', async () => {
    const owner = await signUp('o@example.com');
    const member = await signUp('m@example.com', 'Member');
    const code = await newRoom(owner);
    const join = await call('POST', `/rooms/${code}/token`, { displayName: 'x' }, member.headers);
    expect(join.status).toBe(200);
    const identity = `user:${member.userId}`;
    livekit.join(code, identity);

    const res = await call('POST', `/rooms/${code}/remove`, { identity }, owner.headers);
    expect(res.status).toBe(204);
    expect(livekit.removed).toEqual([{ code, identity }]);
    const again = await call('POST', `/rooms/${code}/token`, { displayName: 'x' }, member.headers);
    expect(again.status).toBe(403);
    // Other rooms of the same owner are unaffected.
    const other = await newRoom(owner);
    expect(
      (await call('POST', `/rooms/${other}/token`, { displayName: 'x' }, member.headers)).status,
    ).toBe(200);
  });

  it('refuses removal by someone who is not the owner', async () => {
    const { code, identity } = await roomWithGuest();
    const other = await signUp('x@example.com');
    const res = await call('POST', `/rooms/${code}/remove`, { identity }, other.headers);
    expect(res.status).toBe(404);
    expect(livekit.removed).toEqual([]);
    expect((await call('POST', `/rooms/${code}/remove`, { identity })).status).toBe(401);
  });

  it('refuses a malformed identity, an unknown identity, and self-removal', async () => {
    const { owner, code } = await roomWithGuest();
    expect(
      (await call('POST', `/rooms/${code}/remove`, { identity: 'nope' }, owner.headers)).status,
    ).toBe(400);
    const unknown = `guest:${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}`;
    expect(
      (await call('POST', `/rooms/${code}/remove`, { identity: unknown }, owner.headers)).status,
    ).toBe(404);
    expect(
      (
        await call(
          'POST',
          `/rooms/${code}/remove`,
          { identity: `user:${owner.userId}` },
          owner.headers,
        )
      ).status,
    ).toBe(400);
  });

  it('ends the room: no new tokens, the media room is deleted, only the owner may', async () => {
    const { owner, code } = await roomWithGuest();
    const other = await signUp('x@example.com');
    expect((await call('POST', `/rooms/${code}/end`, undefined, other.headers)).status).toBe(404);
    expect((await call('POST', `/rooms/${code}/end`, undefined, owner.headers)).status).toBe(204);
    expect(livekit.rooms.has(code)).toBe(false);
    expect((await guestToken(code)).res.status).toBe(404);
    const events = await db.select().from(auditEvents).where(eq(auditEvents.event, 'room_end'));
    expect(events).toHaveLength(1);
  });
});

describe('POST /webhooks/livekit', () => {
  async function signed(event: Record<string, unknown>, tamper = false) {
    const raw = JSON.stringify(event);
    const jwt = new AccessToken(config.livekit.apiKey, TEST_SECRET);
    jwt.sha256 = createHash('sha256').update(raw).digest('base64');
    const authorization = await jwt.toJwt();
    return call('POST', '/webhooks/livekit', tamper ? `${raw} ` : raw, {
      authorization,
      'content-type': 'application/webhook+json',
    });
  }

  it('refuses a missing, forged or tampered request', async () => {
    expect((await call('POST', '/webhooks/livekit', '{}')).status).toBe(401);
    const wrongKey = new AccessToken(
      config.livekit.apiKey,
      'another-secret-also-long-enough-123456',
    );
    wrongKey.sha256 = createHash('sha256').update('{}').digest('base64');
    const forged = await call('POST', '/webhooks/livekit', '{}', {
      authorization: await wrongKey.toJwt(),
    });
    expect(forged.status).toBe(401);
    const code = await newRoom(await signUp('o@example.com'));
    expect((await signed({ event: 'participant_joined', room: { name: code } }, true)).status).toBe(
      401,
    );
  });

  it('removes a blocked person who gets back in, and anyone joining an ended room', async () => {
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    const { body } = await guestToken(code, 'Guest');
    const identity = payloadOf(body?.token ?? '')['sub'] as string;
    await call('POST', `/rooms/${code}/remove`, { identity }, owner.headers);
    livekit.removed.length = 0;

    const joined = await signed({
      event: 'participant_joined',
      room: { name: code },
      participant: { identity },
    });
    expect(joined.status).toBe(204);
    expect(livekit.removed).toEqual([{ code, identity }]);

    // An allowed person is left alone.
    livekit.removed.length = 0;
    await signed({
      event: 'participant_joined',
      room: { name: code },
      participant: { identity: `guest:${'1'.repeat(8)}-1111-1111-1111-${'1'.repeat(12)}` },
    });
    expect(livekit.removed).toEqual([]);

    await call('POST', `/rooms/${code}/end`, undefined, owner.headers);
    await signed({
      event: 'participant_joined',
      room: { name: code },
      participant: { identity: 'guest:late' },
    });
    expect(livekit.removed.map((entry) => entry.identity)).toEqual(['guest:late']);
  });

  describe('screen share limit', () => {
    const who = (n: number) => `guest:${n}`;
    async function roomWithPeople(count: number) {
      const code = await newRoom(await signUp('o@example.com'));
      for (let i = 0; i < count; i++) livekit.join(code, who(i));
      return code;
    }
    const published = (code: string, n: number) => {
      livekit.startShare(code, who(n));
      return signed({
        event: 'track_published',
        room: { name: code },
        participant: { identity: who(n) },
        track: { source: 'SCREEN_SHARE' },
      });
    };

    it('lets three people share and revokes the fourth, and everyone else is locked out', async () => {
      const code = await roomWithPeople(5);
      for (let i = 0; i < 3; i++) await published(code, i);
      // The room is full of shares: the two who are not sharing lose the permission.
      expect(livekit.noShare.has(`${code}/${who(3)}`)).toBe(true);
      expect(livekit.noShare.has(`${code}/${who(4)}`)).toBe(true);
      expect(livekit.sharing.size).toBe(3);
      expect(livekit.startShare(code, who(3))).toBe(false);
    });

    it('revokes the newcomer when a fourth share slips through, and records it', async () => {
      const code = await roomWithPeople(4);
      for (let i = 0; i < 3; i++) await published(code, i);
      // A race: the fourth started before the revocation reached them.
      livekit.noShare.clear();
      await published(code, 3);
      expect(livekit.sharing.has(`${code}/${who(3)}`)).toBe(false);
      expect([...livekit.sharing].sort()).toEqual([0, 1, 2].map((i) => `${code}/${who(i)}`));
      const rows = await db.select().from(auditEvents);
      expect(rows.filter((r) => r.event === 'screen_share_blocked')).toHaveLength(1);
      expect(rows.find((r) => r.event === 'screen_share_blocked')?.actorIdentity).toBe(who(3));
    });

    it('gives the permission back when a share ends or the sharer leaves', async () => {
      const code = await roomWithPeople(4);
      for (let i = 0; i < 3; i++) await published(code, i);
      expect(livekit.noShare.has(`${code}/${who(3)}`)).toBe(true);
      livekit.stopShare(code, who(0));
      await signed({
        event: 'track_unpublished',
        room: { name: code },
        participant: { identity: who(0) },
        track: { source: 'SCREEN_SHARE' },
      });
      expect(livekit.noShare.size).toBe(0);
      expect(livekit.startShare(code, who(3))).toBe(true);
      await published(code, 3);
      expect(livekit.noShare.has(`${code}/${who(0)}`)).toBe(true);

      livekit.rooms.get(code)?.delete(who(1));
      livekit.stopShare(code, who(1));
      await signed({
        event: 'participant_left',
        room: { name: code, numParticipants: 3 },
        participant: { identity: who(1) },
      });
      expect(livekit.noShare.size).toBe(0);
    });

    it('ignores camera tracks', async () => {
      const code = await roomWithPeople(2);
      await signed({
        event: 'track_published',
        room: { name: code },
        participant: { identity: who(0) },
        track: { source: 'CAMERA' },
      });
      expect(livekit.permissionChanges).toEqual([]);
    });
  });

  it('records when someone leaves and shortens the life of an empty room', async () => {
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    const { body } = await guestToken(code, 'Guest');
    const identity = payloadOf(body?.token ?? '')['sub'] as string;
    await signed({
      event: 'participant_left',
      room: { name: code, numParticipants: 0 },
      participant: { identity },
    });
    const [row] = await db.select().from(roomParticipants);
    expect(row?.leftAt).not.toBeNull();
    const [room] = await db.select().from(rooms).where(eq(rooms.code, code));
    const hours = ((room?.expiresAt.getTime() ?? 0) - Date.now()) / 3_600_000;
    expect(hours).toBeLessThanOrEqual(2.01);
    expect(hours).toBeGreaterThan(1.9);
  });
});
