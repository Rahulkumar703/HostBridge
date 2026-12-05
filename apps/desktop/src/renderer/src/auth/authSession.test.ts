import { describe, expect, it, vi } from 'vitest';
import { AuthSession, type TokenStore } from './authSession';

const USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'o@example.com',
  displayName: 'Olly',
};

type Refresh = Awaited<ReturnType<TokenStore['refresh']>>;
const answer = (n: number): Refresh => ok(n, 1_000_000 + 15 * 60 * 1000);
const ok = (n: number, at: number): Refresh => ({
  status: 'ok',
  accessToken: `access-${n}`,
  expiresAt: at,
  user: USER,
});

function setup(saved: string | null = null) {
  let stored = saved;
  const refresh = vi.fn<TokenStore['refresh']>();
  const request = vi.fn(); // main's sign-in answer (login and register)
  const store: TokenStore = {
    login: vi.fn(async () => request()),
    register: vi.fn(async () => request()),
    refresh,
    clear: vi.fn(async () => {
      stored = null;
    }),
  };
  let time = 1_000_000;
  const auth = new AuthSession({
    store,
    now: () => time,
  });
  return {
    auth,
    store,
    request,
    refresh,
    time: () => time,
    advance: (ms: number) => {
      time += ms;
    },
    stored: () => stored,
  };
}

describe('AuthSession', () => {
  it('starts signed out when nothing is saved', async () => {
    const { auth, refresh } = setup();
    refresh.mockResolvedValueOnce({ status: 'signed_out' });
    await auth.restore();
    expect(auth.getState().status).toBe('signedOut');
  });

  it('restores a saved sign-in through main, which keeps the refresh token', async () => {
    const { auth, request, refresh } = setup();
    refresh.mockResolvedValueOnce(ok(2, 2_000_000));
    await auth.restore();
    expect(request).not.toHaveBeenCalled(); // the page never calls /auth/refresh itself
    expect(auth.getState()).toMatchObject({ status: 'signedIn', user: USER });
    expect(await auth.getAccessToken()).toBe('access-2');
  });

  it('signs out when main reports the saved sign-in ended', async () => {
    const { auth, refresh } = setup();
    refresh.mockResolvedValueOnce({ status: 'signed_out' });
    await auth.restore();
    expect(auth.getState().status).toBe('signedOut');
  });

  it('keeps its message when the service cannot be reached', async () => {
    const { auth, refresh } = setup();
    refresh.mockResolvedValueOnce({ status: 'unreachable' });
    await auth.restore();
    expect(auth.getState()).toMatchObject({ status: 'signedOut', error: 'unreachable' });
  });

  it('signs in through main and keeps only the access token in memory', async () => {
    const { auth, request, store } = setup();
    request.mockResolvedValueOnce(answer(1));
    await auth.login('o@example.com', 'a-password');
    expect(auth.getState()).toMatchObject({ status: 'signedIn', busy: false, error: null });
    expect(store.login).toHaveBeenCalledWith('o@example.com', 'a-password');
    expect(JSON.stringify(auth.getState())).not.toContain('access-1');
  });

  it('registers through main', async () => {
    const { auth, request, store } = setup();
    request.mockResolvedValueOnce(answer(1));
    await auth.register('o@example.com', 'a-long-password', 'Olly');
    expect(store.register).toHaveBeenCalledWith('o@example.com', 'a-long-password', 'Olly');
    expect(auth.getState().status).toBe('signedIn');
  });

  it('ignores a sign-in that finishes after sign-out', async () => {
    const { auth, request } = setup();
    let release!: (v: Refresh) => void;
    request.mockImplementationOnce(() => new Promise<Refresh>((r) => (release = r)));
    const pending = auth.login('o@example.com', 'a-password');
    await Promise.resolve();
    await auth.logout();
    release(answer(1));
    await pending;
    expect(auth.getState().status).toBe('signedOut');
  });

  it.each([
    ['login', 401, 'wrong_credentials'],
    ['login', 429, 'rate_limited'],
    ['login', 0, 'unreachable'],
    ['register', 409, 'email_taken'],
    ['register', 403, 'registration_closed'],
    ['register', 400, 'invalid_input'],
  ] as const)('maps a failed %s with status %i to %s', async (action, status, kind) => {
    const { auth, request, refresh } = setup();
    refresh.mockResolvedValueOnce({ status: 'signed_out' });
    await auth.restore();
    request.mockResolvedValueOnce({ status: 'failed', httpStatus: status });
    if (action === 'login') await auth.login('o@example.com', 'x');
    else await auth.register('o@example.com', 'a-long-password', 'Olly');
    expect(auth.getState()).toMatchObject({ status: 'signedOut', error: kind, busy: false });
  });

  it('refreshes an access token that is about to expire, one refresh at a time', async () => {
    const { auth, request, refresh, advance, time } = setup();
    request.mockResolvedValueOnce(answer(1));
    await auth.login('o@example.com', 'a-password');
    expect(await auth.getAccessToken()).toBe('access-1');
    expect(refresh).not.toHaveBeenCalled();

    advance(14.5 * 60 * 1000);
    refresh.mockResolvedValueOnce(ok(2, time() + 15 * 60 * 1000));
    const [a, b] = await Promise.all([auth.getAccessToken(), auth.getAccessToken()]);
    expect([a, b]).toEqual(['access-2', 'access-2']);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('can be handed around as a plain function (this stays bound)', async () => {
    const { auth, request } = setup();
    request.mockResolvedValueOnce(answer(1));
    await auth.login('o@example.com', 'a-password');
    const detached = auth.getAccessToken;
    expect(await detached()).toBe('access-1');
  });

  it('signs out when a refresh is refused', async () => {
    const { auth, request, refresh, advance } = setup();
    request.mockResolvedValueOnce(answer(1));
    await auth.login('o@example.com', 'a-password');
    advance(15 * 60 * 1000);
    refresh.mockResolvedValueOnce({ status: 'signed_out' });
    expect(await auth.getAccessToken()).toBeNull();
    expect(auth.getState().status).toBe('signedOut');
  });

  it('signs out locally first and lets main clear the token and tell the server', async () => {
    const { auth, request, store, stored } = setup();
    request.mockResolvedValueOnce(answer(1));
    await auth.login('o@example.com', 'a-password');
    await auth.logout();
    expect(auth.getState().status).toBe('signedOut');
    expect(store.clear).toHaveBeenCalled();
    expect(stored()).toBeNull();
    expect(request).toHaveBeenCalledTimes(1); // only the login; logout is main's job
    expect(await auth.getAccessToken()).toBeNull();
  });

  it('ignores a refresh that finishes after sign-out', async () => {
    const { auth, request, refresh, advance } = setup();
    request.mockResolvedValueOnce(answer(1));
    await auth.login('o@example.com', 'a-password');
    advance(15 * 60 * 1000);
    let release!: (v: Refresh) => void;
    refresh.mockImplementationOnce(() => new Promise<Refresh>((r) => (release = r)));
    const pending = auth.getAccessToken();
    await Promise.resolve();
    await auth.logout();
    release(ok(9, 9_000_000));
    expect(await pending).toBeNull();
    expect(auth.getState().status).toBe('signedOut');
  });
});
