import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchToken, TokenError } from './tokenClient';

const token = { token: 'jwt', url: 'wss://lk.example.com' };
const ok = () => new Response(JSON.stringify(token), { status: 200 });
const args = { apiUrl: 'https://api.example.com', code: 'abc-defg-hij', displayName: 'Ann' };

describe('fetchToken with the real clock (fake timers)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('waits 400 ms then 800 ms between attempts, then gives up after 3 tries', async () => {
    const fetchFn = vi.fn(async () => new Response('', { status: 503 }));
    const p = fetchToken({ ...args, fetchFn }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(399);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(799);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    const error = await p;
    expect(error).toBeInstanceOf(TokenError);
    expect(error).toMatchObject({ kind: 'unreachable', status: 0 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchFn).toHaveBeenCalledTimes(3); // hard limit, no loop
  });

  it('does not retry a 401 and does not wait', async () => {
    const fetchFn = vi.fn(async () => new Response('', { status: 401 }));
    await expect(fetchToken({ ...args, fetchFn })).rejects.toMatchObject({
      kind: 'rejected',
      status: 401,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('recovers when a later attempt succeeds', async () => {
    const fetchFn = vi
      .fn<() => Promise<Response>>()
      .mockRejectedValueOnce(new TypeError('network'))
      .mockResolvedValueOnce(ok());
    const p = fetchToken({ ...args, fetchFn });
    await vi.advanceTimersByTimeAsync(400);
    await expect(p).resolves.toEqual(token);
    expect(vi.getTimerCount()).toBe(0); // request timers are cleared
  });

  it('aborts a request that hangs past the timeout', async () => {
    const fetchFn = vi.fn(
      (_u: unknown, init?: RequestInit) =>
        new Promise<Response>((_res, rej) =>
          init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))),
        ),
    );
    const p = fetchToken({ ...args, fetchFn: fetchFn as never, retries: 0, timeoutMs: 1000 }).catch(
      (e: unknown) => e,
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(await p).toMatchObject({ kind: 'unreachable' });
  });
});
