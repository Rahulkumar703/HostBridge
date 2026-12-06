import { classifyTokenStatus, type CloudFailure } from './cloud-errors';

export const TOKEN_URL = 'https://token.assemblyai.com/v1/token';
export const TOKEN_TTL_SECONDS = 60;

export type MintResult = { ok: true; token: string } | { ok: false; failure: CloudFailure };

/**
 * Trades an API key for a short-lived streaming token (docs: "temporary tokens"). Runs in main,
 * so the key never leaves it. Any failure becomes a verdict on the key, never an exception.
 */
export async function mintToken(
  secret: string,
  fetchFn: (url: string, init: RequestInit) => Promise<Response>,
): Promise<MintResult> {
  try {
    const response = await fetchFn(TOKEN_URL, {
      method: 'POST',
      headers: { authorization: secret, 'content-type': 'application/json' },
      body: JSON.stringify({ product: 'streaming', expires_in_seconds: TOKEN_TTL_SECONDS }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      return { ok: false, failure: classifyTokenStatus(response.status, body.slice(0, 300)) };
    }
    const json = (await response.json()) as { token?: unknown };
    return typeof json.token === 'string' && json.token.length > 0
      ? { ok: true, token: json.token }
      : { ok: false, failure: 'other' };
  } catch {
    return { ok: false, failure: 'other' };
  }
}
