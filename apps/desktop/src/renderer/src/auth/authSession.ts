import type { AuthUser, RefreshSessionResult, SignInResult } from '@hostbridge/shared';
import { ApiError } from '../api/apiClient';

export type AuthErrorKind =
  | 'wrong_credentials'
  | 'email_taken'
  | 'registration_closed'
  | 'rate_limited'
  | 'invalid_input'
  | 'unreachable';

export interface AuthState {
  /** `loading` only while the saved sign-in is being checked at start. */
  status: 'loading' | 'signedOut' | 'signedIn';
  user: AuthUser | null;
  busy: boolean;
  error: AuthErrorKind | null;
}

/** What the screens use. The real implementation is AuthSession; tests use fakes. */
export interface AuthSessionApi {
  subscribe(listener: () => void): () => void;
  getState(): AuthState;
  restore(): Promise<void>;
  login(email: string, password: string): Promise<void>;
  register(email: string, password: string, displayName: string): Promise<void>;
  logout(): Promise<void>;
  /** A valid access token (refreshing it if it is about to expire), or null if signed out. */
  getAccessToken(): Promise<string | null>;
  /** Gets a new access token now (after the server refused the old one). Null if signed out. */
  refreshAccessToken?(): Promise<string | null>;
}

/**
 * Sign-in and the saved sign-in, both done by the main process (refresh token encrypted there).
 * The page never sees a refresh token: main returns only an access token.
 */
export interface TokenStore {
  login(email: string, password: string): Promise<SignInResult>;
  register(email: string, password: string, displayName: string): Promise<SignInResult>;
  refresh(): Promise<RefreshSessionResult>;
  /** Signs out: main tells the API and deletes the saved token. */
  clear(): Promise<void>;
}

export interface AuthSessionDeps {
  store: TokenStore;
  now?: () => number;
}

/** Refresh a minute before the access token ends. */
const REFRESH_MARGIN_MS = 60 * 1000;

const SIGNED_OUT: AuthState = { status: 'signedOut', user: null, busy: false, error: null };

function kindOf(error: unknown, signingIn: boolean): AuthErrorKind {
  if (!(error instanceof ApiError)) return 'unreachable';
  if (error.status === 0 || error.status >= 500) return 'unreachable';
  if (error.status === 429) return 'rate_limited';
  if (error.status === 409) return 'email_taken';
  if (error.status === 403) return 'registration_closed';
  if (error.status === 401 && signingIn) return 'wrong_credentials';
  return 'invalid_input';
}

/**
 * The signed-in person. The access token lives only in memory; the refresh token never reaches
 * this page (audit decision C). Main refreshes and rotates it.
 */
export class AuthSession implements AuthSessionApi {
  private state: AuthState = { status: 'loading', user: null, busy: false, error: null };
  private readonly listeners = new Set<() => void>();
  private accessToken: string | null = null;
  private accessExpiresAt = 0;
  private generation = 0;
  private refreshing: Promise<string | null> | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: AuthSessionDeps) {
    this.now = deps.now ?? Date.now;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): AuthState => this.state;

  async restore(): Promise<void> {
    await this.refresh();
    // A refused token has already signed out; an unreachable service keeps its message.
    if (this.state.status === 'loading') this.set(SIGNED_OUT);
  }

  async login(email: string, password: string): Promise<void> {
    await this.enter(() => this.deps.store.login(email, password), true);
  }

  async register(email: string, password: string, displayName: string): Promise<void> {
    await this.enter(() => this.deps.store.register(email, password, displayName), false);
  }

  async logout(): Promise<void> {
    this.generation++; // a refresh still in flight must not sign the person in again
    this.forget();
    this.set(SIGNED_OUT);
    // Main tells the API (best effort) and deletes the saved token.
    await this.deps.store.clear().catch(() => undefined);
  }

  /** An arrow function, so it can be handed to other code without losing `this`. */
  getAccessToken = async (): Promise<string | null> => {
    if (this.state.status !== 'signedIn') return null;
    if (this.accessToken && this.now() < this.accessExpiresAt - REFRESH_MARGIN_MS) {
      return this.accessToken;
    }
    return this.refresh();
  };

  /** Forces a refresh even when the token looks valid (the server said 401). */
  refreshAccessToken = async (): Promise<string | null> => {
    if (this.state.status !== 'signedIn') return null;
    return this.refresh();
  };

  private async enter(call: () => Promise<SignInResult>, signingIn: boolean): Promise<void> {
    if (this.state.busy) return;
    const started = ++this.generation;
    this.set({ ...this.state, busy: true, error: null });
    try {
      const result = await call();
      if (started !== this.generation) return; // signed out while this was running
      if (result.status !== 'ok') throw new ApiError(result.httpStatus, null);
      this.accessToken = result.accessToken;
      this.accessExpiresAt = result.expiresAt;
      this.set({ status: 'signedIn', user: result.user, busy: false, error: null });
    } catch (error) {
      if (started !== this.generation) return;
      this.set({ ...this.state, busy: false, error: kindOf(error, signingIn) });
    }
  }

  /** One refresh at a time: a rotated token can only be used once. */
  private refresh(): Promise<string | null> {
    this.refreshing ??= this.doRefresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async doRefresh(): Promise<string | null> {
    const started = this.generation;
    const result = await this.deps.store
      .refresh()
      .catch((): RefreshSessionResult => ({ status: 'unreachable' }));
    if (started !== this.generation) return null; // signed out while this was running
    if (result.status === 'ok') {
      this.accessToken = result.accessToken;
      this.accessExpiresAt = result.expiresAt;
      this.set({ status: 'signedIn', user: result.user, busy: false, error: null });
      return result.accessToken;
    }
    if (result.status === 'signed_out') {
      // The session ended (signed out elsewhere, expired, or a stolen token was detected).
      this.forget();
      this.set(SIGNED_OUT);
    } else if (this.state.status === 'loading') {
      this.set({ ...SIGNED_OUT, error: 'unreachable' });
    }
    return null;
  }

  private forget(): void {
    this.accessToken = null;
    this.accessExpiresAt = 0;
  }

  private set(state: AuthState): void {
    this.state = state;
    for (const listener of [...this.listeners]) listener();
  }
}
