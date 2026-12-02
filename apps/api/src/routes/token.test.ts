import { TokenVerifier } from 'livekit-server-sdk';
import { describe, expect, it } from 'vitest';
import { apiErrorSchema, tokenResponseSchema, TOKEN_TTL_SECONDS } from '@hostbridge/shared';
import { createApp } from '../app';
import { TEST_SECRET, testConfig } from '../test-support';

const CODE = 'ABCDEFGHJK';
const config = testConfig();
const app = createApp(config);

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** Reads the token payload without trusting it (signature is checked separately). */
function payloadOf(token: string): Record<string, unknown> {
  const part = token.split('.')[1] ?? '';
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
}

async function issue(displayName = 'Rahul', code = CODE) {
  const res = await post(`/rooms/${code}/token`, { displayName });
  expect(res.status).toBe(200);
  return tokenResponseSchema.parse(await res.json());
}

describe('POST /rooms/:code/token', () => {
  it('returns a token and the server URL, never cached', async () => {
    const res = await post(`/rooms/${CODE}/token`, { displayName: 'Rahul' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = tokenResponseSchema.parse(await res.json());
    expect(body.url).toBe(config.livekit.url);
  });

  it('signs the token with the configured secret', async () => {
    const { token } = await issue();
    const verifier = new TokenVerifier(config.livekit.apiKey, TEST_SECRET);
    await expect(verifier.verify(token)).resolves.toBeTruthy();
    const wrong = new TokenVerifier(
      config.livekit.apiKey,
      'another-secret-also-long-enough-123456',
    );
    await expect(wrong.verify(token)).rejects.toThrow();
  });

  it('scopes the token to the room with minimal grants (SEC-09)', async () => {
    const { token } = await issue('Rahul');
    const payload = payloadOf(token);
    const video = payload['video'] as Record<string, unknown>;

    expect(video['room']).toBe(CODE);
    expect(video['roomJoin']).toBe(true);
    expect(video['canSubscribe']).toBe(true);
    expect(video['canPublish']).toBe(true);
    expect(video['canPublishData']).toBe(false);
    expect(video['canPublishSources']).toEqual(['microphone', 'camera']);
    // No admin or recording powers.
    for (const forbidden of [
      'roomAdmin',
      'roomCreate',
      'roomList',
      'roomRecord',
      'canUpdateOwnMetadata',
    ]) {
      expect(video[forbidden] ?? false).toBe(false);
    }
    expect(payload['name']).toBe('Rahul');
  });

  it('expires in at most 15 minutes', async () => {
    const before = Math.floor(Date.now() / 1000);
    const { token } = await issue();
    const exp = payloadOf(token)['exp'] as number;
    expect(exp - before).toBeLessThanOrEqual(TOKEN_TTL_SECONDS + 5);
    expect(exp - before).toBeGreaterThan(TOKEN_TTL_SECONDS - 60);
  });

  it('gives every guest a unique identity with the guest: prefix', async () => {
    const a = payloadOf((await issue()).token)['sub'] as string;
    const b = payloadOf((await issue()).token)['sub'] as string;
    expect(a).toMatch(/^guest:[0-9a-f-]{36}$/);
    expect(a).not.toBe(b);
  });

  it('trims the display name', async () => {
    const { token } = await issue('  Rahul  ');
    expect(payloadOf(token)['name']).toBe('Rahul');
  });

  it('never returns the secret', async () => {
    const res = await post(`/rooms/${CODE}/token`, { displayName: 'Rahul' });
    expect(await res.text()).not.toContain(TEST_SECRET);
  });

  it.each([
    ['too short', 'ABC'],
    ['lower case', 'abcdefghjk'],
    ['look-alike characters', '0123456789'],
    ['too long', 'ABCDEFGHJKM'],
    ['markup', '%3Cscript%3Ealert(1)%3C%2Fscript%3E'],
  ])('rejects a room code that is %s, without echoing it', async (_name, code) => {
    const res = await post(`/rooms/${code}/token`, { displayName: 'Rahul' });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(apiErrorSchema.parse(JSON.parse(text)).error.code).toBe('invalid_request');
    expect(text.toLowerCase()).not.toContain('script');
    expect(text).not.toContain(code);
  });

  it.each([
    ['not JSON', '{'],
    ['an array', '[]'],
    ['no name', '{}'],
    ['empty name', { displayName: '' }],
    ['name too long', { displayName: 'x'.repeat(41) }],
    ['name with a control character', { displayName: 'bad\u0007name' }],
    ['name that is not a string', { displayName: 5 }],
  ])('rejects a request body that is %s', async (_name, body) => {
    const res = await post(`/rooms/${CODE}/token`, body);
    expect(res.status).toBe(400);
    expect(apiErrorSchema.parse(await res.json()).error.code).toBe('invalid_request');
  });

  it('rejects an oversized body that has no Content-Length (streamed in chunks)', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(512));
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        // 8 chunks of 512 bytes = 4 KB, far over the 1 KB limit, never declared up front.
        if (sent++ < 8) controller.enqueue(chunk);
        else controller.close();
      },
    });
    const res = await app.request(`/rooms/${CODE}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: stream,
      duplex: 'half',
    } as RequestInit);
    expect(res.status).toBe(413);
    expect(apiErrorSchema.parse(await res.json()).error.code).toBe('payload_too_large');
  });

  it('rejects names that could be used to impersonate someone', async () => {
    for (const displayName of ['evil‮txt', 'sam​', 'a⁦b']) {
      const res = await post(`/rooms/${CODE}/token`, { displayName });
      expect(res.status).toBe(400);
    }
  });

  it('rejects an oversized body', async () => {
    const res = await post(`/rooms/${CODE}/token`, { displayName: 'x'.repeat(5000) });
    expect(res.status).toBe(413);
    expect(apiErrorSchema.parse(await res.json()).error.code).toBe('payload_too_large');
  });

  it('does not answer GET', async () => {
    const res = await app.request(`/rooms/${CODE}/token`);
    expect(res.status).toBe(404);
  });
});
