import { apiErrorSchema } from '@hostbridge/shared';
import { errorData, log } from '../log';

/** A failed API call. `status` is 0 when the service could not be reached at all. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  constructor(status: number, code: string | null) {
    super(`API request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface RequestArgs {
  apiUrl: string;
  path: string;
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  accessToken?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Test hook. */
  fetchFn?: typeof fetch;
}

/**
 * One call to the HostBridge API. Returns the parsed JSON (or undefined for "204 No Content").
 * Never puts secrets in the URL; the access token travels only in the Authorization header.
 */
export async function apiRequest(args: RequestArgs): Promise<unknown> {
  const { apiUrl, path, method = 'GET', body, accessToken, signal, timeoutMs = 8000 } = args;
  const fetchFn = args.fetchFn ?? fetch;
  const started = Date.now();
  // Room codes are not logged: /rooms/ABC... becomes /rooms/:code
  const route = path.replace(/\/rooms\/[^/?]+/, '/rooms/:code').split('?')[0] ?? path;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), timeoutMs);
  const onAbort = () => timeout.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (accessToken) headers['authorization'] = `Bearer ${accessToken}`;
    let response: Response;
    try {
      response = await fetchFn(`${apiUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: timeout.signal,
      });
    } catch (error) {
      log.error('api', 'unreachable', {
        method,
        route,
        ms: Date.now() - started,
        ...errorData(error),
      });
      throw new ApiError(0, null);
    }
    log.debug('api', 'response', {
      method,
      route,
      status: response.status,
      ms: Date.now() - started,
    });
    if (!response.ok) {
      let code: string | null = null;
      try {
        const parsed = apiErrorSchema.safeParse(await response.json());
        if (parsed.success) code = parsed.data.error.code;
      } catch {
        // not JSON: only the status is known
      }
      throw new ApiError(response.status, code);
    }
    if (response.status === 204) return undefined;
    try {
      return await response.json();
    } catch {
      throw new ApiError(0, null);
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
