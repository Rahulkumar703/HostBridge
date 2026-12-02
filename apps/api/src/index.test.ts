import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from '@hostbridge/shared';
import app from './index';

describe('GET /health', () => {
  it('returns ok in the shared response shape', async () => {
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    const body = healthResponseSchema.parse(await res.json());
    expect(body.status).toBe('ok');
  });

  it('returns 404 for unknown routes', async () => {
    const res = await app.request('/nope');
    expect(res.status).toBe(404);
  });
});
