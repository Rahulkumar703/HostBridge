import { describe, expect, it, vi } from 'vitest';
import { checkServerHealth, type FetchLike } from './server-health';

const answer = (ok: boolean, body: unknown): FetchLike =>
  vi.fn(async () => ({ ok, json: async () => body }));

describe('checkServerHealth', () => {
  it('is true for an ok answer with status ok, asking /health on the API port without redirects', async () => {
    const fetchFn = answer(true, { status: 'ok' });
    await expect(checkServerHealth('100.64.0.5', fetchFn)).resolves.toBe(true);
    const [url, init] = (fetchFn as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      { redirect: string; signal: AbortSignal },
    ];
    expect(url).toBe('http://100.64.0.5:8787/health');
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('uses a typed port', async () => {
    const fetchFn = answer(true, { status: 'ok' });
    await checkServerHealth('host:9000', fetchFn);
    expect((fetchFn as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toBe(
      'http://host:9000/health',
    );
  });

  it('is false for a bad address without calling the network', async () => {
    const fetchFn = answer(true, { status: 'ok' });
    await expect(checkServerHealth('http://evil.example', fetchFn)).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('is false for a network error, a non-ok answer, a wrong body or unreadable JSON', async () => {
    const down: FetchLike = async () => {
      throw new Error('ECONNREFUSED');
    };
    await expect(checkServerHealth('100.64.0.5', down)).resolves.toBe(false);
    await expect(checkServerHealth('100.64.0.5', answer(false, { status: 'ok' }))).resolves.toBe(
      false,
    );
    await expect(checkServerHealth('100.64.0.5', answer(true, { status: 'down' }))).resolves.toBe(
      false,
    );
    await expect(checkServerHealth('100.64.0.5', answer(true, 'ok'))).resolves.toBe(false);
    const badJson: FetchLike = async () => ({
      ok: true,
      json: async () => {
        throw new Error('bad json');
      },
    });
    await expect(checkServerHealth('100.64.0.5', badJson)).resolves.toBe(false);
  });

  it('is false when the answer is slower than the timeout', async () => {
    const slow: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    await expect(checkServerHealth('100.64.0.5', slow, 10)).resolves.toBe(false);
  });
});
