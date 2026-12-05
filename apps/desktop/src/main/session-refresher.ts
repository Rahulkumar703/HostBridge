import {
  authResponseSchema,
  type RefreshSessionResult,
  type SignInResult,
} from '@hostbridge/shared';
import type { SecureStore } from './secure-store';

/** The server issues 15-minute access tokens (see the API's auth module). */
export const ACCESS_LIFETIME_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface SessionRefresher {
  /** Refreshes the saved sign-in. The new refresh token is saved here; the page never sees it. */
  refresh(): Promise<RefreshSessionResult>;
  /** Signs in or registers. Saves the refresh token here; the result has no refresh token. */
  signIn(path: '/auth/login' | '/auth/register', body: object): Promise<SignInResult>;
  /** Tells the API (best effort) and deletes the saved token. */
  signOut(): Promise<void>;
}

/**
 * The refresh token lives only in the main process (audit decision C). One refresh runs at a time,
 * because a rotated token can be used only once.
 */
export function createSessionRefresher(
  apiUrl: string,
  store: SecureStore,
  doFetch: FetchLike = fetch as unknown as FetchLike,
  now: () => number = Date.now,
): SessionRefresher {
  let running: Promise<RefreshSessionResult> | null = null;
  /** Bumped by signOut: a refresh that started earlier must not save a token afterwards. */
  let generation = 0;

  const postJson = (path: string, body: object) =>
    doFetch(`${apiUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  const post = (path: string, refreshToken: string) => postJson(path, { refreshToken });

  const run = async (): Promise<RefreshSessionResult> => {
    const started = generation;
    const token = await store.load();
    if (!token) return { status: 'signed_out' };
    try {
      const res = await post('/auth/refresh', token);
      if (res.status === 401) {
        await store.clear(); // signed out elsewhere, expired, or a reused token was detected
        return { status: 'signed_out' };
      }
      if (!res.ok) return { status: 'unreachable' };
      const data = authResponseSchema.parse(await res.json());
      if (started !== generation) return { status: 'signed_out' }; // signed out meanwhile
      await store.save(data.refreshToken);
      return {
        status: 'ok',
        accessToken: data.accessToken,
        expiresAt: now() + ACCESS_LIFETIME_MS,
        user: data.user,
      };
    } catch {
      return { status: 'unreachable' };
    }
  };

  return {
    refresh() {
      running ??= run().finally(() => {
        running = null;
      });
      return running;
    },
    async signIn(path, body) {
      const started = generation;
      try {
        const res = await postJson(path, body);
        if (!res.ok) return { status: 'failed', httpStatus: res.status };
        const data = authResponseSchema.parse(await res.json());
        if (started !== generation) return { status: 'failed', httpStatus: 0 }; // signed out meanwhile
        // If this PC cannot encrypt, nothing is saved and the person signs in again next time.
        await store.save(data.refreshToken).catch(() => false);
        return {
          status: 'ok',
          accessToken: data.accessToken,
          expiresAt: now() + ACCESS_LIFETIME_MS,
          user: data.user,
        };
      } catch {
        return { status: 'failed', httpStatus: 0 };
      }
    },
    async signOut() {
      generation++;
      await running?.catch(() => undefined); // a refresh in flight finishes (or aborts) first
      const token = await store.load().catch(() => null);
      await store.clear().catch(() => undefined);
      if (token) await post('/auth/logout', token).catch(() => undefined);
    },
  };
}
