import { describe, expect, it, vi } from 'vitest';
import { mintToken, TOKEN_URL } from './cloud-token';

const res = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

describe('mintToken', () => {
  it('sends the key only in the authorization header and returns the token', async () => {
    const fetchFn = vi.fn(async () => res(200, { token: 'tmp-token' }));
    await expect(mintToken('SECRET-KEY-1234567890', fetchFn)).resolves.toEqual({
      ok: true,
      token: 'tmp-token',
    });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(TOKEN_URL);
    expect((init.headers as Record<string, string>)['authorization']).toBe('SECRET-KEY-1234567890');
    expect(String(init.body)).not.toContain('SECRET');
    expect(JSON.parse(String(init.body))).toEqual({ product: 'streaming', expires_in_seconds: 60 });
  });

  it('turns failures into a verdict and never throws', async () => {
    expect(await mintToken('k', async () => res(401, 'nope'))).toEqual({
      ok: false,
      failure: 'invalid',
    });
    expect(await mintToken('k', async () => res(400, 'Insufficient funds'))).toEqual({
      ok: false,
      failure: 'exhausted',
    });
    expect(await mintToken('k', async () => res(200, {}))).toEqual({ ok: false, failure: 'other' });
    expect(
      await mintToken('k', async () => {
        throw new Error('offline');
      }),
    ).toEqual({ ok: false, failure: 'other' });
  });
});
