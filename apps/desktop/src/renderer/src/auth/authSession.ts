import { authResponseSchema, type AuthResponse, type AuthUser } from '@hostbridge/shared';
import { apiRequest, ApiError } from '../api/apiClient';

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
}

/** Saved refresh token (encrypted by the main process). */
export interface TokenStore {
  save(token: string): Promise<boolean>;
  load(): Promise<string | null>;
  clear(): Promise<void>;
}

export interface AuthSessionDeps {
  getApiUrl(): Promise<string>;
  store: TokenStore;
  now?: () => number;
  request?: typeof apiRequest;
}

/** The server issues 15-minute access tokens; refresh a minute early. */
const ACCESS_LIFETIME_MS = 15 * 60 * 1000;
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
 * The signed-in person. The access token lives only in memory; the refresh token is handed to
 * the main process to be stored encrypted (never in the page's own storage). Each refresh
 * rotates the refresh token, so the new one is saved at once.
 */
export class AuthSession implements AuthSessionApi {
  private state: AuthState = { status: 'loading', user: null, busy: false, error: null };
  private readonly listeners = new Set<() => void>();
  private accessToken: string | null = null;
  private accessExpiresAt = 0;
  private refreshToken: string | null = null;
  private refreshing: Promise<string | null> | null = null;
  private readonly now: () => number;
  private readonly request: typeof apiRequest;

  constructor(private readonly deps: AuthSessionDeps) {
    this.now = deps.now ?? Date.now;
    this.request = deps.request ?? apiRequest;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): AuthState => this.state;

  async restore(): Promise<void> {
    const saved = await this.deps.store.load().catch(() => null);
    if (!saved) {
      this.set(SIGNED_OUT);
      return;
    }
    this.refreshToken = saved;
    const token = await this.refresh();
    // A refused token has already signed out; an unreachable service keeps its message.
    if (!token && this.state.status === 'loading') this.set(SIGNED_OUT);
  }

  async login(email: string, password: string): Promise<void> {
    await this.enter('/auth/login', { email, password }, true);
  }

  async register(email: string, password: string, displayName: string): Promise<void> {
    await this.enter('/auth/register', { email, password, displayName }, false);
  }

  async logout(): Promise<void> {
    const refreshToken = this.refreshToken;
    this.forget();
    this.set(SIGNED_OUT);
    await this.deps.store.clear().catch(() => undefined);
    if (refreshToken) {
      // Best effort: the local sign-out has already happened.
      await this.request({
        apiUrl: await this.deps.getApiUrl(),
        path: '/auth/logout',
        method: 'POST',
        body: { refreshToken },
      }).catch(() => undefined);
    }
  }

  /** An arrow function, so it can be handed to other code without losing `this`. */
  getAccessToken = async (): Promise<string | null> => {
    if (this.state.status !== 'signedIn') return null;
    if (this.accessToken && this.now() < this.accessExpiresAt - REFRESH_MARGIN_MS) {
      return this.accessToken;
    }
    return this.refresh();
  };

  private async enter(path: string, body: unknown, signingIn: boolean): Promise<void> {
    if (this.state.busy) return;
    this.set({ ...this.state, busy: true, error: null });
    try {
      const data = authResponseSchema.parse(
        await this.request({
          apiUrl: await this.deps.getApiUrl(),
          path,
          method: 'POST',
          body,
        }),
      );
      await this.adopt(data);
    } catch (error) {
      this.set({ ...this.state, busy: false, error: kindOf(error, signingIn) });
    }
  }

  /** Takes a fresh answer from the server: remember the tokens, save the refresh token. */
  private async adopt(data: AuthResponse): Promise<void> {
    this.accessToken = data.accessToken;
    this.accessExpiresAt = this.now() + ACCESS_LIFETIME_MS;
    this.refreshToken = data.refreshToken;
    // If this PC cannot encrypt, nothing is saved and the person signs in again next time.
    await this.deps.store.save(data.refreshToken).catch(() => false);
    this.set({ status: 'signedIn', user: data.user, busy: false, error: null });
  }

  /** One refresh at a time: a rotated token can only be used once. */
  private refresh(): Promise<string | null> {
    this.refreshing ??= this.doRefresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async doRefresh(): Promise<string | null> {
    const refreshToken = this.refreshToken;
    if (!refreshToken) return null;
    try {
      const data = authResponseSchema.parse(
        await this.request({
          apiUrl: await this.deps.getApiUrl(),
          path: '/auth/refresh',
          method: 'POST',
          body: { refreshToken },
        }),
      );
      await this.adopt(data);
      return data.accessToken;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        // The session ended (signed out elsewhere, expired, or a stolen token was detected).
        this.forget();
        this.set(SIGNED_OUT);
        await this.deps.store.clear().catch(() => undefined);
      } else if (this.state.status === 'loading') {
        this.set({ ...SIGNED_OUT, error: 'unreachable' });
      }
      return null;
    }
  }

  private forget(): void {
    this.accessToken = null;
    this.accessExpiresAt = 0;
    this.refreshToken = null;
  }

  private set(state: AuthState): void {
    this.state = state;
    for (const listener of [...this.listeners]) listener();
  }
}
