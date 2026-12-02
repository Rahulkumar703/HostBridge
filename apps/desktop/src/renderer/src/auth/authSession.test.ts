import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/apiClient';
import { AuthSession, type TokenStore } from './authSession';

const USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'o@example.com',
  displayName: 'Olly',
};
const answer = (n: number) => ({
  accessToken: `access-${n}`,
  refreshToken: `refresh-token-number-${String(n).padStart(4, '0')}`,
  user: USER,
});

function setup(saved: string | null = null) {
  let stored = saved;
  const store: TokenStore = {
    save: vi.fn(async (token: string) => {
      stored = token;
      return true;
    }),
    load: vi.fn(async () => stored),
    clear: vi.fn(async () => {
      stored = null;
    }),
  };
  let time = 1_000_000;
  const request = vi.fn();
  const auth = new AuthSession({
    getApiUrl: async () => 'http://127.0.0.1:8787',
    store,
    now: () => time,
    request: request as never,
  });
  return {
    auth,
    store,
    request,
    advance: (ms: number) => {
      time += ms;
    },
    stored: () => stored,
  };
}

describe('AuthSession', () => {
  it('starts signed out when nothing is saved', async () => {
    const { auth, request } = setup();
    await auth.restore();
    expect(auth.getState().status).toBe('signedOut');
    expect(request).not.toHaveBeenCalled();
  });

  it('restores a saved sign-in and saves the rotated refresh token', async () => {
    const { auth, request, stored } = setup('old-refresh-token-0000000000');
    request.mockResolvedValueOnce(answer(2));
    await auth.restore();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/auth/refresh',
        body: { refreshToken: 'old-refresh-token-0000000000' },
      }),
    );
    expect(auth.getState()).toMatchObject({ status: 'signedIn', user: USER });
    expect(stored()).toBe(answer(2).refreshToken);
    expect(await auth.getAccessToken()).toBe('access-2');
  });

  it('forgets a saved sign-in the server no longer accepts', async () => {
    const { auth, request, store, stored } = setup('old-refresh-token-0000000000');
    request.mockRejectedValueOnce(new ApiError(401, 'unauthorized'));
    await auth.restore();
    expect(auth.getState().status).toBe('signedOut');
    expect(store.clear).toHaveBeenCalled();
    expect(stored()).toBeNull();
  });

  it('keeps a saved sign-in when the service cannot be reached', async () => {
    const { auth, request, stored } = setup('old-refresh-token-0000000000');
    request.mockRejectedValueOnce(new ApiError(0, null));
    await auth.restore();
    expect(auth.getState()).toMatchObject({ status: 'signedOut', error: 'unreachable' });
    expect(stored()).toBe('old-refresh-token-0000000000');
  });

  it('signs in and saves the refresh token, keeping the access token only in memory', async () => {
    const { auth, request, store } = setup();
    request.mockResolvedValueOnce(answer(1));
    await auth.login('o@example.com', 'a-password');
    expect(auth.getState()).toMatchObject({ status: 'signedIn', busy: false, error: null });
    expect(store.save).toHaveBeenCalledWith(answer(1).refreshToken);
    expect(JSON.stringify(auth.getState())).not.toContain('access-1');
  });

  it.each([
    ['login', 401, 'wrong_credentials'],
    ['login', 429, 'rate_limited'],
    ['login', 0, 'unreachable'],
    ['register', 409, 'email_taken'],
    ['register', 403, 'registration_closed'],
    ['register', 400, 'invalid_input'],
  ] as const)('maps a failed %s with status %i to %s', async (action, status, kind) => {
    const { auth, request } = setup();
    await auth.restore();
    request.mockRejectedValueOnce(new ApiError(status, null));
    if (action === 'login') await auth.login('o@example.com', 'x');
    else await auth.register('o@example.com', 'a-long-password', 'Olly');
    expect(auth.getState()).toMatchObject({ status: 'signedOut', error: kind, busy: false });
  });

  it('refreshes an access token that is about to expire, one refresh at a time', async () => {
    const { auth, request, advance } = setup();
    request.mockResolvedValueOnce(answer(1));
    await auth.login('o@example.com', 'a-password');
    expect(await auth.getAccessToken()).toBe('access-1');
    expect(request).toHaveBeenCalledTimes(1);

    advance(14.5 * 60 * 1000);
    request.mockResolvedValueOnce(answer(2));
    const [a, b] = await Promise.all([auth.getAccessToken(), auth.getAccessToken()]);
    expect([a, b]).toEqual(['access-2', 'access-2']);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('can be handed around as a plain function (this stays bound)', async () => {
    const { auth, request } = setup();
    request.mockResolvedValueOnce(answer(1));
    await auth.login('o@example.com', 'a-password');
    const detached = auth.getAccessToken;
    expect(await detached()).toBe('access-1');
  });

  it('signs out when a refresh is refused', async () => {
    const { auth, request, advance } = setup();
    request.mockResolvedValueOnce(answer(1));
    await auth.login('o@example.com', 'a-password');
    advance(15 * 60 * 1000);
    request.mockRejectedValueOnce(new ApiError(401, 'unauthorized'));
    expect(await auth.getAccessToken()).toBeNull();
    expect(auth.getState().status).toBe('signedOut');
  });

  it('signs out locally first, clears the saved token and tells the server', async () => {
    const { auth, request, store, stored } = setup();
    request.mockResolvedValueOnce(answer(1));
    await auth.login('o@example.com', 'a-password');
    request.mockRejectedValueOnce(new ApiError(0, null)); // the server cannot be reached
    await auth.logout();
    expect(auth.getState().status).toBe('signedOut');
    expect(store.clear).toHaveBeenCalled();
    expect(stored()).toBeNull();
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        path: '/auth/logout',
        body: { refreshToken: answer(1).refreshToken },
      }),
    );
    expect(await auth.getAccessToken()).toBeNull();
  });
});
