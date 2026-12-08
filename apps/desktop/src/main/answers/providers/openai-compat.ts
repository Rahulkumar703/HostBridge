/**
 * OpenAI-style adapter (Groq now; another provider later): `POST {base}/chat/completions`
 * with `stream: true`, header `Authorization: Bearer <key>`.
 *
 * Sources (Context7, 2026-12-06):
 * - https://console.groq.com/docs/api-reference#chat-create (`stream`, terminated by
 *   `data: [DONE]`; `max_completion_tokens`; `reasoning_effort` low/medium/high for
 *   `openai/gpt-oss-20b`, 400 for unsupported values)
 * - https://console.groq.com/docs/rate-limits (429 Too Many Requests; `retry-after` in seconds is
 *   set only on a 429; limits are per organization)
 *
 * NOT verified from official docs:
 * - the 429 error body. This code assumes the OpenAI-style `{error:{message,type,code}}` and
 *   looks for "per day" / "(TPD)" / "(RPD)" / `insufficient_quota` to tell a used-up daily quota
 *   from a short rate limit, and "try again in 1h2m3s" for the reset. Confirm with a live call;
 * - that completion tokens include hidden reasoning (an allowance is added in the catalog);
 * - delta shape `choices[0].delta.content` is the standard OpenAI format, not captured from Groq.
 */
import {
  parseDailyLimits,
  parseDuration,
  parseRetryAfter,
  ProviderHttpError,
  readLimited,
} from './types';
import type { AnswerProvider, AnswerRequest, FailureClass, FetchLike } from './types';
import type { AnswerProviderId } from '@hostbridge/shared';
import { parseSse } from '../sse';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function openAiChunkText(chunk: unknown): string {
  if (!isRecord(chunk) || !Array.isArray(chunk.choices)) return '';
  const first: unknown = chunk.choices[0];
  if (!isRecord(first) || !isRecord(first.delta)) return '';
  return typeof first.delta.content === 'string' ? first.delta.content : '';
}

const DAILY = /per day|\(TPD\)|\(RPD\)|insufficient_quota|exceeded your current quota/i;

export function createOpenAiCompatProvider(
  id: AnswerProviderId,
  fetchFn: FetchLike,
): AnswerProvider {
  return {
    id,
    async *stream(request: AnswerRequest, key: string, signal: AbortSignal, onLimits) {
      const body = {
        model: request.model,
        stream: true,
        max_completion_tokens: request.maxOutputTokens + (request.reasoningTokenAllowance ?? 0),
        ...(request.reasoningEffort ? { reasoning_effort: request.reasoningEffort } : {}),
        messages: [
          { role: 'system', content: request.system },
          ...request.turns.map((t) => ({ role: t.role, content: t.text })),
        ],
      };
      const res = await fetchFn(`${request.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal,
      });
      if (!res.ok) throw new ProviderHttpError(res.status, await readLimited(res), res.headers);
      if (!res.body) throw new Error('Empty response');
      const limits = parseDailyLimits(res.headers);
      if (limits) onLimits?.(limits);
      for await (const ev of parseSse(res.body)) {
        if (ev.data.trim() === '[DONE]') return;
        let json: unknown;
        try {
          json = JSON.parse(ev.data);
        } catch {
          continue;
        }
        if (isRecord(json) && isRecord(json.error)) throw new Error('Stream error');
        const text = openAiChunkText(json);
        if (text) yield text;
      }
    },
    classify(status, body): FailureClass {
      if (status === 401 || status === 403) return 'invalid';
      if (status === 402) return 'exhausted';
      if (status === 429) return DAILY.test(body) ? 'exhausted' : 'cooldown';
      if (status === 408 || status >= 500) return 'retry';
      return 'other';
    },
    cooldownMs(body, headers, now) {
      return parseRetryAfter(headers, now) ?? tryAgainMs(body);
    },
    exhaustedResetMs: (body, headers, now) => parseRetryAfter(headers, now) ?? tryAgainMs(body),
  };
}

function tryAgainMs(body: string): number | undefined {
  const m = /try again in ([0-9hms.\s]+)/i.exec(body);
  return m?.[1] ? parseDuration(m[1]) : undefined;
}
