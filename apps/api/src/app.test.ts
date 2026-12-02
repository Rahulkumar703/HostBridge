import { describe, expect, it } from 'vitest';
import { apiErrorSchema, healthResponseSchema } from '@hostbridge/shared';
import { createApp } from './app';
import { testConfig, testDeps } from './test-support';

const app = createApp(testConfig(), testDeps());

describe('GET /health', () => {
  it('returns ok in the shared response shape', async () => {
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    expect(healthResponseSchema.parse(await res.json()).status).toBe('ok');
  });
});

describe('unknown routes and server errors', () => {
  it('returns a generic 404 in the shared error shape', async () => {
    const res = await app.request('/nope');
    expect(res.status).toBe(404);
    expect(apiErrorSchema.parse(await res.json()).error.code).toBe('not_found');
  });

  it('returns a generic 500 that does not echo error details', async () => {
    const failing = createApp(testConfig(), testDeps());
    failing.get('/boom', () => {
      throw new Error('internal detail with a secret-looking value xyz123');
    });
    const res = await failing.request('/boom');
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('xyz123');
    expect(apiErrorSchema.parse(JSON.parse(text)).error.code).toBe('server_error');
  });
});

describe('CORS', () => {
  const preflight = (origin: string) =>
    app.request('/rooms/ABCDEFGHJK/token', {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
    });

  it('allows the desktop app origins', async () => {
    for (const origin of ['app://hostbridge', 'http://localhost:5173']) {
      const res = await preflight(origin);
      expect(res.headers.get('access-control-allow-origin')).toBe(origin);
    }
  });

  it('does not allow other origins', async () => {
    for (const origin of ['https://evil.example', 'app://hostbridge.evil.com', 'null']) {
      const res = await preflight(origin);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    }
  });
});
