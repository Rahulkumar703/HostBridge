import { apiErrorSchema, tokenResponseSchema, type TokenResponse } from '@hostbridge/shared';
import { errorData, log } from '../log';

export type TokenErrorKind = 'rejected' | 'unreachable';

export class TokenError extends Error {
  readonly kind: TokenErrorKind;
  /** The HTTP status of a rejection (400, 401, 403, 404, 409, 429...), else 0. */
  readonly status: number;
  /** The API's error code of a rejection (for example 'room_locked'), when it sent one. */
  readonly code: string | null;
  constructor(kind: TokenErrorKind, status = 0, code: string | null = null) {
    super(`Token request failed: ${kind}`);
    this.name = 'TokenError';
    this.kind = kind;
    this.status = status;
    this.code = code;
  }
}

export interface FetchTokenArgs {
  apiUrl: string;
  code: string;
  displayName: string;
  /** Set when signed in: the person joins as their account, not as a guest. */
  accessToken?: string;
  signal?: AbortSignal;
  /** Test hooks. */
  fetchFn?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Extra attempts after the first one, for network errors and 5xx only (FR-16). */
  retries?: number;
  timeoutMs?: number;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Asks the API for a LiveKit token. Retries with exponential backoff and a hard limit; a 4xx
 * answer is final (the request itself is wrong), so it is never retried.
 */
export async function fetchToken(args: FetchTokenArgs): Promise<TokenResponse> {
  const {
    apiUrl,
    code,
    displayName,
    accessToken,
    signal,
    fetchFn = fetch,
    sleep = realSleep,
    retries = 2,
    timeoutMs = 8000,
  } = args;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(400 * 2 ** (attempt - 1));
    if (signal?.aborted) throw new TokenError('unreachable');

    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), timeoutMs);
    const onAbort = () => timeout.abort();
    signal?.addEventListener('abort', onAbort);
    try {
      const response = await fetchFn(`${apiUrl}/rooms/${encodeURIComponent(code)}/token`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ displayName }),
        signal: timeout.signal,
      });
      log.debug('token', 'response', { attempt, status: response.status });
      if (response.ok) {
        const parsed = tokenResponseSchema.safeParse(await response.json());
        if (parsed.success) return parsed.data;
        // A malformed answer from the server: retry like a server error.
      } else if (response.status >= 400 && response.status < 500) {
        const body = apiErrorSchema.safeParse(await response.json().catch(() => null));
        throw new TokenError(
          'rejected',
          response.status,
          body.success ? body.data.error.code : null,
        );
      }
    } catch (error) {
      if (error instanceof TokenError) throw error;
      if (signal?.aborted) throw new TokenError('unreachable');
      log.warn('token', 'request failed, will retry', { attempt, ...errorData(error) });
      // Network error or timeout: retry.
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw new TokenError('unreachable');
}
