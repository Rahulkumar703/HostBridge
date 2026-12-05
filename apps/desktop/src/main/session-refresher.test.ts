import { describe, expect, it, vi } from 'vitest';
import { ACCESS_LIFETIME_MS, createSessionRefresher } from './session-refresher';

const USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'o@example.com',
  displayName: 'O',
};
const OLD = 'old-refresh-token-0000000000';
const NEW = 'new-refresh-token-0000000000';

function setup(saved: string | null = OLD) {
  let stored = saved;
  const store = {
    save: vi.fn(async (t: string) => {
      stored = t;
      return true;
    }),
    load: vi.fn(async () => stored),
    clear: vi.fn(async () => {
      stored = null;
    }),
  };
  const doFetch = vi.fn();
  const refresher = createSessionRefresher('https://api.example.com', store, doFetch, () => 1000);
  return { refresher, store, doFetch, stored: () => stored };
}

const reply = (status: number, body: unknown = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

describe('session refresher', () => {
  it('returns only the access token, expiry and user, and saves the rotated token', async () => {
    const { refresher, doFetch, stored } = setup();
    doFetch.mockResolvedValueOnce(
      reply(200, { accessToken: 'acc', refreshToken: NEW, user: USER }),
    );
    const result = await refresher.refresh();
    expect(result).toEqual({
      status: 'ok',
      accessToken: 'acc',
      expiresAt: 1000 + ACCESS_LIFETIME_MS,
      user: USER,
    });
    expect(JSON.stringify(result)).not.toContain(NEW);
    expect(stored()).toBe(NEW);
    expect(doFetch).toHaveBeenCalledWith(
      'https://api.example.com/auth/refresh',
      expect.objectContaining({ body: JSON.stringify({ refreshToken: OLD }) }),
    );
  });

  it('is signed out without a saved token and does not call the API', async () => {
    const { refresher, doFetch } = setup(null);
    await expect(refresher.refresh()).resolves.toEqual({ status: 'signed_out' });
    expect(doFetch).not.toHaveBeenCalled();
  });

  it('removes the saved token when the server refuses it', async () => {
    const { refresher, doFetch, stored } = setup();
    doFetch.mockResolvedValueOnce(reply(401));
    await expect(refresher.refresh()).resolves.toEqual({ status: 'signed_out' });
    expect(stored()).toBeNull();
  });

  it('keeps the saved token when the service is unreachable or fails', async () => {
    const { refresher, doFetch, stored } = setup();
    doFetch.mockRejectedValueOnce(new Error('offline'));
    await expect(refresher.refresh()).resolves.toEqual({ status: 'unreachable' });
    doFetch.mockResolvedValueOnce(reply(503));
    await expect(refresher.refresh()).resolves.toEqual({ status: 'unreachable' });
    doFetch.mockResolvedValueOnce(reply(200, { nonsense: true }));
    await expect(refresher.refresh()).resolves.toEqual({ status: 'unreachable' });
    expect(stored()).toBe(OLD);
  });

  it('runs one refresh at a time', async () => {
    const { refresher, doFetch } = setup();
    doFetch.mockResolvedValue(reply(200, { accessToken: 'acc', refreshToken: NEW, user: USER }));
    await Promise.all([refresher.refresh(), refresher.refresh()]);
    expect(doFetch).toHaveBeenCalledTimes(1);
  });

  it('signs in in main: saves the refresh token and returns none', async () => {
    const { refresher, doFetch, stored } = setup(null);
    doFetch.mockResolvedValueOnce(
      reply(200, { accessToken: 'acc', refreshToken: NEW, user: USER }),
    );
    const result = await refresher.signIn('/auth/login', { email: 'o@example.com', password: 'p' });
    expect(result).toEqual({
      status: 'ok',
      accessToken: 'acc',
      expiresAt: 1000 + ACCESS_LIFETIME_MS,
      user: USER,
    });
    expect(JSON.stringify(result)).not.toContain(NEW);
    expect(stored()).toBe(NEW);
  });

  it('reports a refused or unreachable sign-in without saving anything', async () => {
    const { refresher, doFetch, stored } = setup(null);
    doFetch.mockResolvedValueOnce(reply(401));
    await expect(refresher.signIn('/auth/login', {})).resolves.toEqual({
      status: 'failed',
      httpStatus: 401,
    });
    doFetch.mockRejectedValueOnce(new Error('offline'));
    await expect(refresher.signIn('/auth/login', {})).resolves.toEqual({
      status: 'failed',
      httpStatus: 0,
    });
    expect(stored()).toBeNull();
  });

  it('does not save a sign-in that finishes after sign-out', async () => {
    const { refresher, doFetch, stored } = setup(null);
    let release!: (v: unknown) => void;
    doFetch.mockImplementationOnce(() => new Promise((r) => (release = r)));
    const pending = refresher.signIn('/auth/login', {});
    await Promise.resolve();
    await refresher.signOut();
    release(reply(200, { accessToken: 'acc', refreshToken: NEW, user: USER }));
    await expect(pending).resolves.toEqual({ status: 'failed', httpStatus: 0 });
    expect(stored()).toBeNull();
  });

  it('signs out: deletes the token and tells the server, even if that fails', async () => {
    const { refresher, doFetch, stored } = setup();
    doFetch.mockRejectedValueOnce(new Error('offline'));
    await refresher.signOut();
    expect(stored()).toBeNull();
    expect(doFetch).toHaveBeenCalledWith(
      'https://api.example.com/auth/logout',
      expect.objectContaining({ body: JSON.stringify({ refreshToken: OLD }) }),
    );
  });

  it('does not let a refresh in flight save a token after sign-out', async () => {
    const { refresher, doFetch, stored } = setup();
    let release!: (v: unknown) => void;
    doFetch.mockImplementationOnce(() => new Promise((r) => (release = r)));
    doFetch.mockResolvedValue(reply(200));
    const pending = refresher.refresh();
    await Promise.resolve();
    const out = refresher.signOut();
    release(reply(200, { accessToken: 'acc', refreshToken: NEW, user: USER }));
    await expect(pending).resolves.toEqual({ status: 'signed_out' });
    await out;
    expect(stored()).toBeNull();
  });
});
