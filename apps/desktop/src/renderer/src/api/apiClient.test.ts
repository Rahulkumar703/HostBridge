import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest } from './apiClient';

const base = { apiUrl: 'https://api.example.com' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('apiRequest', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sends the access token only in the Authorization header', async () => {
    const fetchFn = vi.fn(async () => json({ a: 1 }));
    await apiRequest({ ...base, path: '/rooms/ABC?x=1', accessToken: 'secret-token', fetchFn });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain('secret-token');
    expect(init.headers).toMatchObject({ authorization: 'Bearer secret-token' });
    expect(init.method).toBe('GET');
  });

  it('sends a JSON body with a content type, and none when there is no body', async () => {
    const fetchFn = vi.fn(async () => json({}));
    await apiRequest({ ...base, path: '/x', method: 'POST', body: { a: 1 }, fetchFn });
    await apiRequest({ ...base, path: '/x', fetchFn });
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit][];
    expect(calls[0]?.[1].body).toBe('{"a":1}');
    expect(calls[0]?.[1].headers).toMatchObject({ 'content-type': 'application/json' });
    expect(calls[1]?.[1].body).toBeUndefined();
    expect(calls[1]?.[1].headers).not.toHaveProperty('authorization');
  });

  it('returns undefined for 204', async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
    await expect(apiRequest({ ...base, path: '/x', fetchFn })).resolves.toBeUndefined();
  });

  it('throws ApiError with status 401 and the server error code', async () => {
    const fetchFn = vi.fn(async () =>
      json({ error: { code: 'unauthorized', message: 'expired' } }, 401),
    );
    const error = await apiRequest({ ...base, path: '/x', fetchFn }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'unauthorized' });
    expect(fetchFn).toHaveBeenCalledTimes(1); // no retry here
  });

  it('keeps only the status when the error body is not the API shape', async () => {
    const fetchFn = vi.fn(async () => new Response('<html>', { status: 502 }));
    await expect(apiRequest({ ...base, path: '/x', fetchFn })).rejects.toMatchObject({
      status: 502,
      code: null,
    });
  });

  it('maps a network failure to status 0', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('network');
    });
    await expect(apiRequest({ ...base, path: '/x', fetchFn })).rejects.toMatchObject({ status: 0 });
  });

  it('maps an unreadable success body to status 0', async () => {
    const fetchFn = vi.fn(async () => new Response('not json', { status: 200 }));
    await expect(apiRequest({ ...base, path: '/x', fetchFn })).rejects.toMatchObject({ status: 0 });
  });

  it('times out a hanging request and clears its timer', async () => {
    const fetchFn = vi.fn(
      (_u: unknown, init?: RequestInit) =>
        new Promise<Response>((_res, rej) =>
          init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))),
        ),
    );
    const p = apiRequest({ ...base, path: '/x', timeoutMs: 500, fetchFn: fetchFn as never }).catch(
      (e: unknown) => e,
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(await p).toMatchObject({ status: 0 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts when the caller cancels', async () => {
    const ctl = new AbortController();
    const fetchFn = vi.fn(
      (_u: unknown, init?: RequestInit) =>
        new Promise<Response>((_res, rej) =>
          init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))),
        ),
    );
    const p = apiRequest({
      ...base,
      path: '/x',
      signal: ctl.signal,
      fetchFn: fetchFn as never,
    }).catch((e: unknown) => e);
    ctl.abort();
    expect(await p).toMatchObject({ status: 0 });
  });
});
