import { healthResponseSchema } from '@hostbridge/shared';
import { customUrls } from './environments';

/** How long the health check waits for an answer (ms). */
export const HEALTH_TIMEOUT_MS = 4000;

export type FetchLike = (
  url: string,
  init: { signal: AbortSignal; redirect: 'error' },
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/**
 * Asks the health API of a typed server address (GET /health). True only for a 200 answer with
 * status "ok". Anything else (bad address, no answer, wrong reply, redirect) is false: the page
 * never gets error text. Redirects are refused, so a typed address cannot send the check elsewhere.
 */
export async function checkServerHealth(
  address: string,
  fetchFn: FetchLike = fetch as unknown as FetchLike,
  timeoutMs: number = HEALTH_TIMEOUT_MS,
): Promise<boolean> {
  let apiUrl: string;
  try {
    apiUrl = customUrls(address).apiUrl;
  } catch {
    return false;
  }
  return checkApiHealth(apiUrl, fetchFn, timeoutMs);
}

/** Same check for a ready API base URL (the built-in server). */
export async function checkApiHealth(
  apiUrl: string,
  fetchFn: FetchLike = fetch as unknown as FetchLike,
  timeoutMs: number = HEALTH_TIMEOUT_MS,
): Promise<boolean> {
  try {
    const response = await fetchFn(`${apiUrl}/health`, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
    return response.ok && healthResponseSchema.safeParse(await response.json()).success;
  } catch {
    return false;
  }
}
