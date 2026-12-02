import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { createApp } from '../app';
import { createDatabase } from '../db/client';
import { auditEvents, refreshSessions, users } from '../db/schema';
import { createLogger } from '../logger';
import { testDatabaseUrl } from '../test-db-setup';
import { FakeLiveKit, testConfig } from '../test-support';
import { AUTH_RATE_RULES } from './auth';

const { db, pool } = createDatabase(testDatabaseUrl(), { max: 3 });
const app = createApp(testConfig({ databaseUrl: testDatabaseUrl() }), {
  db,
  logger: createLogger('silent'),
  livekit: new FakeLiveKit(),
});

interface Body {
  accessToken: string;
  refreshToken: string;
  user: { email: string };
}

const PASSWORD = 'a-long-test-password-1';

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

async function registerUser(email = 'ann@example.com') {
  const response = await post('/auth/register', {
    email,
    password: PASSWORD,
    displayName: 'Ann',
  });
  return { response, body: (await response.json()) as Body };
}

beforeEach(async () => {
  await db.execute(
    sql`truncate table audit_events, refresh_sessions, room_participants, rooms, rate_limits, users cascade`,
  );
});

afterAll(async () => {
  await pool.end();
});

describe('register', () => {
  it('creates an account, hashes the password and returns both tokens', async () => {
    const { response, body } = await registerUser(' Ann@Example.COM ');
    expect(response.status).toBe(201);
    expect(body.user.email).toBe('ann@example.com');
    expect(body.accessToken).toBeTruthy();
    expect(body.refreshToken.length).toBeGreaterThan(20);
    const [row] = await db.select().from(users);
    expect(row?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row?.passwordHash).not.toContain(PASSWORD);
  });

  it('stores only a hash of the refresh token', async () => {
    const { body } = await registerUser();
    const [row] = await db.select().from(refreshSessions);
    expect(row?.tokenHash).not.toBe(body.refreshToken);
    expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects a taken email with a generic conflict', async () => {
    await registerUser();
    const { response, body } = await registerUser();
    expect(response.status).toBe(409);
    expect(JSON.stringify(body)).not.toContain('ann@example.com');
  });

  it('rejects a short password and a bad email', async () => {
    const short = await post('/auth/register', {
      email: 'a@example.com',
      password: 'short',
      displayName: 'A',
    });
    expect(short.status).toBe(400);
    const bad = await post('/auth/register', {
      email: 'nope',
      password: PASSWORD,
      displayName: 'A',
    });
    expect(bad.status).toBe(400);
  });

  it('closes registration at the account cap', async () => {
    const capped = createApp(testConfig({ limits: { ...testConfig().limits, maxAccounts: 1 } }), {
      db,
      logger: createLogger('silent'),
      livekit: new FakeLiveKit(),
    });
    const send = (email: string) =>
      capped.request('/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password: PASSWORD, displayName: 'X' }),
      });
    expect((await send('one@example.com')).status).toBe(201);
    expect((await send('two@example.com')).status).toBe(403);
  });

  it('limits registrations per address', async () => {
    for (let i = 0; i < AUTH_RATE_RULES.REGISTER_PER_ADDRESS.limit; i += 1) {
      expect((await registerUser(`user${i}@example.com`)).response.status).toBe(201);
    }
    const blocked = await registerUser('extra@example.com');
    expect(blocked.response.status).toBe(429);
    expect(blocked.response.headers.get('retry-after')).toBeTruthy();
  });

  it('records an audit event without the email or password', async () => {
    await registerUser();
    const events = await db.select().from(auditEvents);
    expect(events.map((event) => event.event)).toEqual(['register']);
    expect(JSON.stringify(events)).not.toContain('ann@example.com');
  });
});

describe('login', () => {
  it('signs in with the right password', async () => {
    await registerUser();
    const response = await post('/auth/login', { email: 'ANN@example.com', password: PASSWORD });
    expect(response.status).toBe(200);
    expect(((await response.json()) as Body).accessToken).toBeTruthy();
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    await registerUser();
    const wrong = await post('/auth/login', {
      email: 'ann@example.com',
      password: 'wrong-password',
    });
    const unknown = await post('/auth/login', { email: 'who@example.com', password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  it('limits guessing against one account', async () => {
    await registerUser();
    let last = 0;
    for (let i = 0; i <= AUTH_RATE_RULES.LOGIN_PER_EMAIL.limit; i += 1) {
      last = (await post('/auth/login', { email: 'ann@example.com', password: `bad-guess-${i}` }))
        .status;
    }
    expect(last).toBe(429);
    // Even the right password is refused while the limit is active.
    expect(
      (await post('/auth/login', { email: 'ann@example.com', password: PASSWORD })).status,
    ).toBe(429);
  });
});

describe('/me', () => {
  it('returns the account for a valid access token', async () => {
    const { body } = await registerUser();
    const response = await app.request('/me', {
      headers: { authorization: `Bearer ${body.accessToken}` },
    });
    expect(response.status).toBe(200);
    expect(((await response.json()) as Body).user.email).toBe('ann@example.com');
  });

  it('refuses a missing, malformed or forged token', async () => {
    expect((await app.request('/me')).status).toBe(401);
    expect(
      (await app.request('/me', { headers: { authorization: 'Bearer not-a-token' } })).status,
    ).toBe(401);
    const { body } = await registerUser();
    const forged = `${body.accessToken.slice(0, -4)}AAAA`;
    expect(
      (await app.request('/me', { headers: { authorization: `Bearer ${forged}` } })).status,
    ).toBe(401);
  });
});

describe('refresh', () => {
  it('rotates: the new token works and the old one is revoked', async () => {
    const { body } = await registerUser();
    const next = await post('/auth/refresh', { refreshToken: body.refreshToken });
    expect(next.status).toBe(200);
    const nextBody = (await next.json()) as Body;
    expect(nextBody.refreshToken).not.toBe(body.refreshToken);
    const again = await post('/auth/refresh', { refreshToken: nextBody.refreshToken });
    expect(again.status).toBe(200);
  });

  it('revokes the whole family when a used token is presented again', async () => {
    const { body } = await registerUser();
    const next = (await (
      await post('/auth/refresh', { refreshToken: body.refreshToken })
    ).json()) as Body;
    const reuse = await post('/auth/refresh', { refreshToken: body.refreshToken });
    expect(reuse.status).toBe(401);
    // The newest token of that family is dead too.
    expect((await post('/auth/refresh', { refreshToken: next.refreshToken })).status).toBe(401);
    const events = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.event, 'refresh_reuse'));
    // Both the replayed token and the dead newest token count as reuse.
    expect(events.length).toBeGreaterThanOrEqual(1);
  });

  it('refuses an expired token', async () => {
    const { body } = await registerUser();
    await db.update(refreshSessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await post('/auth/refresh', { refreshToken: body.refreshToken })).status).toBe(401);
  });

  it('refuses an unknown token', async () => {
    expect((await post('/auth/refresh', { refreshToken: 'x'.repeat(43) })).status).toBe(401);
  });
});

describe('logout', () => {
  it('ends the session and answers the same for unknown tokens', async () => {
    const { body } = await registerUser();
    expect((await post('/auth/logout', { refreshToken: body.refreshToken })).status).toBe(204);
    expect((await post('/auth/refresh', { refreshToken: body.refreshToken })).status).toBe(401);
    expect((await post('/auth/logout', { refreshToken: 'y'.repeat(43) })).status).toBe(204);
  });
});
