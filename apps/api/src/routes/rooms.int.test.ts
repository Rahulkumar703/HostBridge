import { createHash } from 'node:crypto';
import { AccessToken, TokenVerifier } from 'livekit-server-sdk';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  apiErrorSchema,
  ROOM_MAX_PARTICIPANTS,
  TOKEN_TTL_SECONDS,
  parseMeetingMetadata,
  participantsResponseSchema,
  tokenResponseSchema,
} from '@hostbridge/shared';
import { createApp } from '../app';
import { createDatabase } from '../db/client';
import { applyChatClosed, applySavedMedia } from '../room-controls';
import { findRoomByCode } from '../rooms';
import { enforceShareLimit } from '../screen-share-limit';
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
    const refused = await call('POST', '/rooms', undefined, owner.headers);
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      'too_many_open',
    );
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
    const refused = await make();
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      'too_many_today',
    );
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
    expect(video['canPublishData']).toBe(true); // in-call chat (ADR-0015)
    expect(video['canPublishSources']).toEqual([
      'microphone',
      'camera',
      'screen_share',
      'screen_share_audio',
    ]);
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
    expect((payload['video'] as Record<string, unknown>)['canPublishData']).toBe(true);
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
    expect(await res.json()).toEqual({
      participants: [{ identity, name: 'Guest', micOff: false, cameraOff: false }],
      locked: false,
      chatClosed: false,
      micsOff: false,
      camerasOff: false,
    });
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

async function signedEvent(event: Record<string, unknown>, tamper = false) {
  const raw = JSON.stringify(event);
  const jwt = new AccessToken(config.livekit.apiKey, TEST_SECRET);
  jwt.sha256 = createHash('sha256').update(raw).digest('base64');
  const authorization = await jwt.toJwt();
  return call('POST', '/webhooks/livekit', tamper ? `${raw} ` : raw, {
    authorization,
    'content-type': 'application/webhook+json',
  });
}

describe('POST /webhooks/livekit', () => {
  const signed = signedEvent;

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

  it('records who started the meeting once, from the first person who joins', async () => {
    const code = await newRoom(await signUp('o@example.com'));
    const join = (identity: string, name: string, joinedAtMs: number) => {
      livekit.join(code, identity, name);
      return signed({
        event: 'participant_joined',
        room: { name: code },
        participant: { identity, name, joinedAtMs },
      });
    };
    expect((await join('guest:a', '  Ann‮ ', 1_700_000_000_000)).status).toBe(204);
    expect(parseMeetingMetadata(livekit.metadata.get(code))).toEqual({
      startedBy: 'Ann',
      startedAt: 1_700_000_000_000,
      ownerIdentity: expect.stringMatching(/^user:/),
    });
    // A later joiner (the starter may even have left) never replaces it.
    await join('guest:b', 'Bob', 1_700_000_100_000);
    livekit.rooms.get(code)?.delete('guest:a');
    await join('guest:c', 'Cy', 1_700_000_200_000);
    expect(livekit.metadataWrites).toBe(1);
    expect(parseMeetingMetadata(livekit.metadata.get(code))?.startedBy).toBe('Ann');
  });

  it('does not write the meeting start for an ended room or an unnamed person', async () => {
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    livekit.join(code, 'guest:x', '');
    await signed({
      event: 'participant_joined',
      room: { name: code },
      participant: { identity: 'guest:x', name: '  ' },
    });
    expect(livekit.metadataWrites).toBe(0);
    await call('POST', `/rooms/${code}/end`, undefined, owner.headers);
    await signed({
      event: 'participant_joined',
      room: { name: code },
      participant: { identity: 'guest:y', name: 'Yan' },
    });
    expect(livekit.metadataWrites).toBe(0);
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

  it('does not shrink the room when the server still lists someone, and restores it on join', async () => {
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    const { body } = await guestToken(code, 'Guest');
    const identity = payloadOf(body?.token ?? '')['sub'] as string;
    livekit.join(code, 'guest:other');
    await signed({
      event: 'participant_left',
      room: { name: code, numParticipants: 0 }, // a late event
      participant: { identity },
    });
    const hoursLeft = async () => {
      const [row] = await db.select().from(rooms).where(eq(rooms.code, code));
      return ((row?.expiresAt.getTime() ?? 0) - Date.now()) / 3_600_000;
    };
    expect(await hoursLeft()).toBeGreaterThan(23);

    // Shrunk by a real empty room, then someone joins again: the 24 hours come back.
    livekit.rooms.get(code)?.clear();
    await signed({
      event: 'participant_left',
      room: { name: code, numParticipants: 0 },
      participant: { identity },
    });
    expect(await hoursLeft()).toBeLessThan(2.01);
    await signed({
      event: 'participant_joined',
      room: { name: code },
      participant: { identity },
    });
    expect(await hoursLeft()).toBeGreaterThan(23);
  });

  describe('owner joins move the end time (ADR-0009 amendment)', () => {
    const HOUR = 3_600_000;
    async function agedRoom(ageHours: number, hoursLeft: number) {
      const owner = await signUp('o@example.com');
      const code = await newRoom(owner);
      await db
        .update(rooms)
        .set({
          createdAt: new Date(Date.now() - ageHours * HOUR),
          expiresAt: new Date(Date.now() + hoursLeft * HOUR),
        })
        .where(eq(rooms.code, code));
      return { owner, code, ownerIdentity: `user:${owner.userId}` };
    }
    const roomRow = async (code: string) =>
      (await db.select().from(rooms).where(eq(rooms.code, code)))[0];
    const hoursLeft = async (code: string) =>
      (((await roomRow(code))?.expiresAt.getTime() ?? 0) - Date.now()) / HOUR;
    const join = (code: string, identity: string) =>
      signed({ event: 'participant_joined', room: { name: code }, participant: { identity } });

    it('gives the room 24 hours from the owner’s join', async () => {
      const { code, ownerIdentity } = await agedRoom(20, 4);
      expect((await join(code, ownerIdentity)).status).toBe(204);
      expect(await hoursLeft(code)).toBeGreaterThan(23.9);
      expect(await hoursLeft(code)).toBeLessThanOrEqual(24.01);
      expect((await roomRow(code))?.ownerLastJoinedAt).not.toBeNull();
    });

    it('does not move the end time when a guest joins', async () => {
      const { code } = await agedRoom(20, 4);
      await join(code, 'guest:someone');
      expect(await hoursLeft(code)).toBeLessThan(4.01);
      expect((await roomRow(code))?.ownerLastJoinedAt).toBeNull();
    });

    it('never keeps a room open more than 7 days after it was made', async () => {
      const { code, ownerIdentity } = await agedRoom(160, 1);
      await join(code, ownerIdentity);
      expect(await hoursLeft(code)).toBeGreaterThan(7.9);
      expect(await hoursLeft(code)).toBeLessThanOrEqual(8.01);
    });

    it('still closes an empty room 2 hours later, and a guest join restores the owner’s time', async () => {
      const { code, ownerIdentity } = await agedRoom(20, 4);
      await join(code, ownerIdentity);
      livekit.rooms.get(code)?.clear();
      await signed({
        event: 'participant_left',
        room: { name: code, numParticipants: 0 },
        participant: { identity: ownerIdentity },
      });
      expect(await hoursLeft(code)).toBeLessThan(2.01);
      await join(code, 'guest:back');
      expect(await hoursLeft(code)).toBeGreaterThan(23.9);
    });

    it('shows the new end time in GET /rooms', async () => {
      const { owner, code, ownerIdentity } = await agedRoom(20, 4);
      await join(code, ownerIdentity);
      const body = (await (await call('GET', '/rooms', undefined, owner.headers)).json()) as {
        expiresAt: string;
      }[];
      expect((Date.parse(body[0]?.expiresAt ?? '') - Date.now()) / HOUR).toBeGreaterThan(23.9);
    });

    it('does not reopen an ended room when the owner joins', async () => {
      const { owner, code, ownerIdentity } = await agedRoom(20, 4);
      await call('POST', `/rooms/${code}/end`, undefined, owner.headers);
      await join(code, ownerIdentity);
      expect(await hoursLeft(code)).toBeLessThan(4.01);
      expect((await roomRow(code))?.ownerLastJoinedAt).toBeNull();
    });
  });

  it('retries the share limit when the media server fails once', async () => {
    const code = await newRoom(await signUp('o@example.com'));
    for (let i = 0; i < 4; i++) livekit.join(code, `guest:${i}`);
    for (let i = 0; i < 4; i++) livekit.startShare(code, `guest:${i}`);
    const original = livekit.listShareStates.bind(livekit);
    let failures = 1;
    livekit.listShareStates = async (c: string) => {
      if (failures-- > 0) throw new Error('media server unavailable');
      return original(c);
    };
    const res = await signed({
      event: 'track_published',
      room: { name: code },
      participant: { identity: 'guest:3' },
      track: { source: 'SCREEN_SHARE' },
    });
    expect(res.status).toBe(204);
    expect(livekit.sharing.size).toBe(3);
  });
});

describe('room lock and closed chat', () => {
  const grants = (token: string) => payloadOf(token)['video'] as Record<string, unknown>;
  const ownerToken = async (owner: Session, code: string) =>
    call('POST', `/rooms/${code}/token`, { displayName: 'x' }, owner.headers);

  it('lets only the owner lock, and only a locked room refuses guests (403 room_locked)', async () => {
    const owner = await signUp('o@example.com');
    const other = await signUp('p@example.com');
    const code = await newRoom(owner);
    expect(
      (await call('POST', `/rooms/${code}/lock`, { locked: true }, other.headers)).status,
    ).toBe(404);
    expect((await call('POST', `/rooms/${code}/lock`, { locked: true })).status).toBe(401);
    expect(
      (await call('POST', `/rooms/${code}/lock`, { locked: 'yes' }, owner.headers)).status,
    ).toBe(400);
    expect((await guestToken(code)).res.status).toBe(200);

    expect(
      (await call('POST', `/rooms/${code}/lock`, { locked: true }, owner.headers)).status,
    ).toBe(204);
    const refused = await guestToken(code);
    expect(refused.res.status).toBe(403);
    expect(await refused.res.json()).toEqual({
      error: { code: 'room_locked', message: 'This room is locked by the owner.' },
    });
    // A signed-in person who is not the owner is refused too; the owner always gets in.
    const second = await call('POST', `/rooms/${code}/token`, { displayName: 'x' }, other.headers);
    expect(second.status).toBe(403);
    expect((await ownerToken(owner, code)).status).toBe(200);
    const list = await call('GET', `/rooms/${code}/participants`, undefined, owner.headers);
    expect(await list.json()).toMatchObject({ locked: true, chatClosed: false });

    // Someone already in the call can still get a fresh token to reconnect.
    livekit.join(code, `user:${other.userId}`, 'P');
    expect(
      (await call('POST', `/rooms/${code}/token`, { displayName: 'x' }, other.headers)).status,
    ).toBe(200);

    expect(
      (await call('POST', `/rooms/${code}/lock`, { locked: false }, owner.headers)).status,
    ).toBe(204);
    expect((await guestToken(code)).res.status).toBe(200);
  });

  it('closes the chat: tokens of non-owners lose data publishing, the owner keeps it', async () => {
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    const stranger = await signUp('s@example.com');
    livekit.join(code, 'guest:11111111-1111-1111-1111-111111111111', 'Ann');
    livekit.join(code, `user:${owner.userId}`, 'Owner');
    expect(
      (await call('POST', `/rooms/${code}/chat`, { closed: true }, stranger.headers)).status,
    ).toBe(404);
    expect((await call('POST', `/rooms/${code}/chat`, { closed: 1 }, owner.headers)).status).toBe(
      400,
    );

    expect(
      (await call('POST', `/rooms/${code}/chat`, { closed: true }, owner.headers)).status,
    ).toBe(204);
    expect(grants((await guestToken(code)).body?.token ?? '')['canPublishData']).toBe(false);
    const ownerRes = tokenResponseSchema.parse(await (await ownerToken(owner, code)).json());
    expect(grants(ownerRes.token)['canPublishData']).toBe(true);
    // People already in the call are updated at once; the owner is left alone.
    expect(livekit.noData.has(`${code}/guest:11111111-1111-1111-1111-111111111111`)).toBe(true);
    expect(livekit.noData.has(`${code}/user:${owner.userId}`)).toBe(false);
    expect(parseMeetingMetadata(livekit.metadata.get(code))).toMatchObject({
      chatClosed: true,
      ownerIdentity: `user:${owner.userId}`,
    });
    const list = await call('GET', `/rooms/${code}/participants`, undefined, owner.headers);
    expect(await list.json()).toMatchObject({ locked: false, chatClosed: true });

    expect(
      (await call('POST', `/rooms/${code}/chat`, { closed: false }, owner.headers)).status,
    ).toBe(204);
    expect(grants((await guestToken(code)).body?.token ?? '')['canPublishData']).toBe(true);
    expect(livekit.noData.size).toBe(0);
    expect(parseMeetingMetadata(livekit.metadata.get(code))?.chatClosed).toBeUndefined();
  });

  it('keeps who started the meeting when the chat is closed, and the closed flag when the meeting starts', async () => {
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    const event = (identity: string, name: string) =>
      signedEvent({
        event: 'participant_joined',
        room: { name: code },
        participant: { identity, name, joinedAtMs: 1_700_000_000_000 },
      });
    livekit.join(code, 'guest:aaaaaaaa-1111-1111-1111-111111111111', 'Ann');
    await event('guest:aaaaaaaa-1111-1111-1111-111111111111', 'Ann');
    await call('POST', `/rooms/${code}/chat`, { closed: true }, owner.headers);
    expect(parseMeetingMetadata(livekit.metadata.get(code))).toMatchObject({
      startedBy: 'Ann',
      chatClosed: true,
    });

    // The meeting starts after the chat was closed: the flag is kept next to the start.
    const second = await newRoom(owner);
    await call('POST', `/rooms/${second}/chat`, { closed: true }, owner.headers);
    livekit.join(second, 'guest:bbbbbbbb-1111-1111-1111-111111111111', 'Bea');
    await signedEvent({
      event: 'participant_joined',
      room: { name: second },
      participant: {
        identity: 'guest:bbbbbbbb-1111-1111-1111-111111111111',
        name: 'Bea',
        joinedAtMs: 1_700_000_000_000,
      },
    });
    expect(parseMeetingMetadata(livekit.metadata.get(second))).toMatchObject({
      startedBy: 'Bea',
      chatClosed: true,
    });
  });

  it('says locked (403) before full (409) when a locked room is also full', async () => {
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    for (let i = 0; i < ROOM_MAX_PARTICIPANTS; i += 1) {
      livekit.join(code, `guest:${String(i).padStart(8, '0')}-1111-1111-1111-111111111111`, 'G');
    }
    expect((await guestToken(code)).res.status).toBe(409);
    await call('POST', `/rooms/${code}/lock`, { locked: true }, owner.headers);
    expect((await guestToken(code)).res.status).toBe(403);
  });

  it('takes data rights from a non-owner who joins after the chat was closed, not from the owner', async () => {
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    await call('POST', `/rooms/${code}/chat`, { closed: true }, owner.headers);
    const guest = 'guest:cccccccc-1111-1111-1111-111111111111';
    const ownerIdentity = `user:${owner.userId}`;
    for (const [identity, name] of [
      [guest, 'Cy'],
      [ownerIdentity, 'Owner'],
    ] as const) {
      livekit.join(code, identity, name);
      await signedEvent({
        event: 'participant_joined',
        room: { name: code },
        participant: { identity, name, joinedAtMs: 1_700_000_000_000 },
      });
    }
    expect(livekit.noData.has(`${code}/${guest}`)).toBe(true);
    expect(livekit.noData.has(`${code}/${ownerIdentity}`)).toBe(false);
  });

  it('does not let a share-limit run overlapping a chat close give chat back (one permissions lock)', async () => {
    class Gated extends FakeLiveKit {
      gate: Promise<void> | null = null;
      entered = false;
      readonly ops: string[] = [];
      override async listShareStates(code: string) {
        this.entered = true;
        if (this.gate) await this.gate;
        return super.listShareStates(code);
      }
      override setScreenSharePermission(code: string, identity: string, allowed: boolean) {
        this.ops.push('share');
        return super.setScreenSharePermission(code, identity, allowed);
      }
      override setDataPublishPermission(code: string, identity: string, allowed: boolean) {
        this.ops.push('data');
        return super.setDataPublishPermission(code, identity, allowed);
      }
    }
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    const row = await findRoomByCode(db, code);
    if (!row) throw new Error('room missing');
    const gated = new Gated();
    const deps = { db, logger: createLogger('silent'), livekit: gated };
    for (let i = 0; i < 4; i += 1) {
      const identity = `guest:${String(i).padStart(8, '0')}-1111-1111-1111-111111111111`;
      gated.join(code, identity, `G${i}`);
      gated.startShare(code, identity); // four sharers: the limit run must revoke one
    }
    let release: () => void = () => undefined;
    gated.gate = new Promise<void>((resolve) => (release = resolve));
    const limit = enforceShareLimit(deps, row, undefined);
    await vi.waitFor(() => expect(gated.entered).toBe(true));
    const close = applyChatClosed(deps, row, true);
    // The chat close must wait for the limit run: nothing was changed by it yet.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(gated.ops).toEqual([]);
    release();
    await Promise.all([limit, close]);
    const firstData = gated.ops.indexOf('data');
    expect(gated.ops.slice(0, firstData)).toContain('share');
    expect(gated.ops.lastIndexOf('share')).toBeLessThan(firstData);
  });
});

describe('microphones and cameras the owner turned off (ADR-0035)', () => {
  const grants = (token: string) =>
    payloadOf(token)['video'] as { canPublish?: boolean; canPublishSources?: string[] };
  const tokenOf = async (code: string, person?: Session) => {
    const res = await call('POST', `/rooms/${code}/token`, { displayName: 'Any' }, person?.headers);
    return grants(tokenResponseSchema.parse(await res.json()).token);
  };
  const setAllowed = async (
    kind: 'microphone' | 'camera',
    code: string,
    owner: Session,
    allowed: boolean,
    identity?: string,
  ) => {
    const body = identity ? { identity, allowed } : { allowed };
    const res = await call('POST', `/rooms/${code}/${kind}`, body, owner.headers);
    expect(res.status).toBe(204);
  };
  const roomOf = async (code: string, owner: Session) =>
    participantsResponseSchema.parse(
      await (await call('GET', `/rooms/${code}/participants`, undefined, owner.headers)).json(),
    );

  it('still counts after everyone left, for people who come back and new ones, not the owner', async () => {
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    // Nobody is in the call any more.
    await setAllowed('microphone', code, owner, false);
    await setAllowed('camera', code, owner, false);
    expect(await roomOf(code, owner)).toMatchObject({ micsOff: true, camerasOff: true });
    expect((await tokenOf(code)).canPublishSources).toEqual(['screen_share', 'screen_share_audio']);
    expect((await tokenOf(code, owner)).canPublishSources).toContain('microphone');
    await setAllowed('microphone', code, owner, true);
    expect((await tokenOf(code)).canPublishSources).toContain('microphone');
    expect((await tokenOf(code)).canPublishSources).not.toContain('camera');
  });

  it('remembers one person, over the room switch, until the switch for everyone is used', async () => {
    const owner = await signUp('o@example.com');
    const ann = await signUp('a@example.com', 'Ann');
    const bob = await signUp('b@example.com', 'Bob');
    const code = await newRoom(owner);
    const annId = `user:${ann.userId}`;
    await tokenOf(code, ann);
    await tokenOf(code, bob);
    await setAllowed('microphone', code, owner, false, annId);
    expect((await tokenOf(code, ann)).canPublishSources).not.toContain('microphone');
    expect((await tokenOf(code, ann)).canPublishSources).not.toContain('microphone'); // a third join
    expect((await tokenOf(code, bob)).canPublishSources).toContain('microphone');
    livekit.join(code, annId, 'Ann');
    expect((await roomOf(code, owner)).participants).toEqual([
      { identity: annId, name: 'Ann', micOff: true, cameraOff: false },
    ]);

    await setAllowed('microphone', code, owner, false);
    await setAllowed('microphone', code, owner, true, annId);
    expect((await tokenOf(code, ann)).canPublishSources).toContain('microphone');
    expect((await tokenOf(code, bob)).canPublishSources).not.toContain('microphone');
    await setAllowed('microphone', code, owner, true);
    expect((await tokenOf(code, bob)).canPublishSources).toContain('microphone');
  });

  it('never hands out an empty list, which LiveKit reads as everything', async () => {
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    await setAllowed('microphone', code, owner, false);
    await setAllowed('camera', code, owner, false);
    for (let i = 0; i < 3; i += 1) {
      const identity = `guest:${String(i).padStart(8, '0')}-1111-1111-1111-111111111111`;
      livekit.join(code, identity, 'G');
      livekit.startShare(code, identity);
    }
    expect((await tokenOf(code)).canPublish).toBe(false);
  });

  it('corrects someone who joins with a token from before the change', async () => {
    const owner = await signUp('o@example.com');
    const code = await newRoom(owner);
    const guest = 'guest:cccccccc-1111-1111-1111-111111111111';
    await setAllowed('camera', code, owner, false);
    livekit.join(code, guest, 'Cy');
    const row = await findRoomByCode(db, code);
    await applySavedMedia({ db, livekit }, row!, guest);
    expect(livekit.noCamera.has(`${code}/${guest}`)).toBe(true);
    expect(livekit.noMic.has(`${code}/${guest}`)).toBe(false);
  });
});
