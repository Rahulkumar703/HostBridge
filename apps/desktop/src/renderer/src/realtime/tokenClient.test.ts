import { describe, expect, it, vi } from 'vitest';
import { fetchToken, TokenError } from './tokenClient';

const OK = { token: 'jwt', url: 'ws://127.0.0.1:7880' };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const base = { apiUrl: 'http://127.0.0.1:8787', code: 'ABCDEFGHJK', displayName: 'Rahul' };

describe('fetchToken', () => {
  it('posts the name to the room endpoint and returns the parsed token', async () => {
    const fetchFn = vi.fn(async () => json(OK));
    const result = await fetchToken({ ...base, fetchFn });
    expect(result).toEqual(OK);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:8787/rooms/ABCDEFGHJK/token');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ displayName: 'Rahul' });
  });

  it('sends the access token in the Authorization header only when signed in', async () => {
    const fetchFn = vi.fn(async () => json(OK));
    await fetchToken({ ...base, fetchFn });
    await fetchToken({ ...base, accessToken: 'access-jwt', fetchFn });
    const headers = (index: number) =>
      (fetchFn.mock.calls[index] as unknown as [string, RequestInit])[1].headers as Record<
        string,
        string
      >;
    expect(headers(0)['authorization']).toBeUndefined();
    expect(headers(1)['authorization']).toBe('Bearer access-jwt');
    const url = (fetchFn.mock.calls[1] as unknown as [string])[0];
    expect(url).not.toContain('access-jwt');
  });

  it('reports the status of a rejection', async () => {
    const fetchFn = vi.fn(async () => json({ error: { code: 'forbidden' } }, 403));
    await expect(fetchToken({ ...base, fetchFn })).rejects.toMatchObject({
      kind: 'rejected',
      status: 403,
    });
  });

  it('reports the API error code of a rejection', async () => {
    const fetchFn = vi.fn(async () => json({ error: { code: 'room_locked', message: 'x' } }, 403));
    await expect(fetchToken({ ...base, fetchFn })).rejects.toMatchObject({
      status: 403,
      code: 'room_locked',
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('does not retry when the server rejects the request (4xx)', async () => {
    const fetchFn = vi.fn(async () => json({ error: { code: 'invalid_request' } }, 400));
    const sleep = vi.fn(async () => undefined);
    await expect(fetchToken({ ...base, fetchFn, sleep })).rejects.toMatchObject({
      kind: 'rejected',
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('retries server errors with exponential backoff, then succeeds', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json({}, 503))
      .mockResolvedValueOnce(json({}, 500))
      .mockResolvedValueOnce(json(OK));
    const sleep = vi.fn(async () => undefined);
    await expect(fetchToken({ ...base, fetchFn, sleep })).resolves.toEqual(OK);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((call) => (call as unknown[])[0])).toEqual([400, 800]);
  });

  it('gives up after the retry limit (no infinite loop)', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('network down');
    });
    const sleep = vi.fn(async () => undefined);
    await expect(fetchToken({ ...base, fetchFn, sleep })).rejects.toMatchObject({
      kind: 'unreachable',
    });
    expect(fetchFn).toHaveBeenCalledTimes(3); // first try plus two retries
  });

  it('treats an unreadable answer from the server as a failure and retries', async () => {
    const fetchFn = vi.fn(async () => json({ unexpected: true }));
    const sleep = vi.fn(async () => undefined);
    await expect(fetchToken({ ...base, fetchFn, sleep, retries: 1 })).rejects.toBeInstanceOf(
      TokenError,
    );
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('stops waiting when a request takes too long', async () => {
    const fetchFn = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('x', 'AbortError')),
          );
        }),
    );
    await expect(
      fetchToken({
        ...base,
        fetchFn: fetchFn as unknown as typeof fetch,
        timeoutMs: 20,
        retries: 0,
      }),
    ).rejects.toMatchObject({ kind: 'unreachable' });
  });

  it('stops immediately when the caller cancels', async () => {
    const controller = new AbortController();
    const fetchFn = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('x', 'AbortError')),
          );
        }),
    );
    const pending = fetchToken({
      ...base,
      fetchFn: fetchFn as unknown as typeof fetch,
      signal: controller.signal,
      sleep: async () => undefined,
    });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: 'unreachable' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
