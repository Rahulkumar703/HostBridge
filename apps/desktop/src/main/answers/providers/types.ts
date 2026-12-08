import type { AnswerProviderId } from '@hostbridge/shared';
import type { PromptTurn } from '../prompt';

/** What a failed provider call means for the key that was used (RA-22 to RA-25). */
export type FailureClass = 'invalid' | 'exhausted' | 'cooldown' | 'retry' | 'other';

export interface AnswerRequest {
  model: string;
  baseUrl: string;
  system: string;
  turns: PromptTurn[];
  maxOutputTokens: number;
  reasoningEffort?: string;
  reasoningTokenAllowance?: number;
}

/** The part of `fetch` the providers use (so tests can fake it). */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<Response>;

/** Daily request limit info a provider reports on a reply (Groq headers; Gemini sends none). */
export interface RateLimitInfo {
  limit: number;
  remaining: number;
  /** Ms from the reply until the daily counter resets, when the provider says. */
  resetMs?: number;
}

export interface AnswerProvider {
  readonly id: AnswerProviderId;
  /**
   * Yields answer text pieces. Throws `ProviderHttpError` for a non-2xx reply. `onLimits` is called
   * once, with the exact daily request numbers, when the reply carries them.
   */
  stream(
    request: AnswerRequest,
    key: string,
    signal: AbortSignal,
    onLimits?: (info: RateLimitInfo) => void,
  ): AsyncIterable<string>;
  classify(status: number, body: string, headers: Headers): FailureClass;
  /** How long to wait after a rate limit, if the provider says (Retry-After or similar). */
  cooldownMs(body: string, headers: Headers, now: number): number | undefined;
  /** When a used-up quota ends, in ms from now, if the provider says. */
  exhaustedResetMs(body: string, headers: Headers, now: number): number | undefined;
}

/** A non-2xx reply. The body is for `classify` only and is never logged or shown. */
export class ProviderHttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    readonly headers: Headers,
  ) {
    super(`HTTP ${String(status)}`);
    this.name = 'ProviderHttpError';
  }
}

export async function readLimited(res: Response, max = 4000): Promise<string> {
  try {
    return (await res.text()).slice(0, max);
  } catch {
    return '';
  }
}

/** `Retry-After`: seconds or an HTTP date. Undefined when absent or unusable. */
export function parseRetryAfter(headers: Headers, now: number): number | undefined {
  const raw = headers.get('retry-after')?.trim();
  if (!raw) return undefined;
  if (/^\d+(\.\d+)?$/.test(raw)) return Math.round(Number(raw) * 1000);
  const date = Date.parse(raw);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

/** "1h2m3.5s", "850ms" -> milliseconds. */
export function parseDuration(text: string): number | undefined {
  let total = 0;
  let found = false;
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) {
    found = true;
    const n = Number(m[1]);
    total += m[2] === 'h' ? n * 3_600_000 : m[2] === 'm' ? n * 60_000 : m[2] === 's' ? n * 1000 : n;
  }
  return found ? Math.round(total) : undefined;
}

/** `x-ratelimit-*-requests` headers (always requests per day on Groq). Undefined when absent. */
export function parseDailyLimits(headers: Headers): RateLimitInfo | undefined {
  const limit = Number(headers.get('x-ratelimit-limit-requests'));
  const remaining = Number(headers.get('x-ratelimit-remaining-requests'));
  if (!headers.get('x-ratelimit-limit-requests') || !headers.get('x-ratelimit-remaining-requests'))
    return undefined;
  if (!Number.isFinite(limit) || !Number.isFinite(remaining) || limit <= 0) return undefined;
  const resetMs = parseDuration(headers.get('x-ratelimit-reset-requests') ?? '');
  return {
    limit,
    remaining: Math.max(0, remaining),
    ...(resetMs !== undefined ? { resetMs } : {}),
  };
}
