/**
 * Gemini adapter: native `v1beta` `models/{model}:streamGenerateContent?alt=sse`.
 *
 * Sources (Context7, 2026-12-06):
 * - https://ai.google.dev/gemini-api/docs/generate-content/text-generation (SSE call with `alt=sse`,
 *   header `x-goog-api-key`, `generationConfig.maxOutputTokens`)
 * - https://ai.google.dev/api/generate-content (`thinkingConfig.thinkingLevel` MINIMAL, parts with
 *   `thought: true`, Candidate.content.parts)
 * - https://ai.google.dev/gemini-api/docs/generate-content/api-errors (error body
 *   `{error:{code,message,status,details[]}}`; 400 API_KEY_INVALID, 401, 402, 403, 429
 *   RESOURCE_EXHAUSTED, 5xx)
 *
 * NOT verified from official docs (marked in code too):
 * - that `gemini-3.5-flash-lite` is the exact id and accepts thinkingLevel MINIMAL;
 * - the exact shape of a 429 body that separates a per-day quota from a per-minute limit. The
 *   classifier looks for `PerDay` (the quotaId style Google uses) and `retryDelay`; confirm with a
 *   live call;
 * - the per-chunk streaming JSON was read from the GenerateContentResponse reference, not captured.
 */
import { parseRetryAfter, ProviderHttpError, readLimited } from './types';
import type { AnswerProvider, AnswerRequest, FailureClass, FetchLike } from './types';
import { parseSse } from '../sse';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Text parts of one streamed chunk, without the model's thoughts. */
export function geminiChunkText(chunk: unknown): string {
  if (!isRecord(chunk) || !Array.isArray(chunk.candidates)) return '';
  const first: unknown = chunk.candidates[0];
  if (!isRecord(first) || !isRecord(first.content) || !Array.isArray(first.content.parts))
    return '';
  let text = '';
  for (const part of first.content.parts as unknown[]) {
    if (isRecord(part) && typeof part.text === 'string' && part.thought !== true) text += part.text;
  }
  return text;
}

export function createGeminiProvider(fetchFn: FetchLike): AnswerProvider {
  return {
    id: 'gemini',
    async *stream(request: AnswerRequest, key: string, signal: AbortSignal) {
      const body = {
        systemInstruction: { parts: [{ text: request.system }] },
        contents: request.turns.map((t) => ({
          role: t.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: t.text }],
        })),
        generationConfig: {
          maxOutputTokens: request.maxOutputTokens,
          thinkingConfig: { thinkingLevel: 'MINIMAL' },
        },
      };
      const res = await fetchFn(
        `${request.baseUrl}/models/${request.model}:streamGenerateContent?alt=sse`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify(body),
          signal,
        },
      );
      if (!res.ok) throw new ProviderHttpError(res.status, await readLimited(res), res.headers);
      if (!res.body) throw new Error('Empty response');
      for await (const ev of parseSse(res.body)) {
        let json: unknown;
        try {
          json = JSON.parse(ev.data);
        } catch {
          continue; // a damaged chunk is skipped
        }
        if (isRecord(json) && isRecord(json.error)) throw new Error('Stream error');
        const text = geminiChunkText(json);
        if (text) yield text;
      }
    },
    classify(status, body): FailureClass {
      if (status === 401 || status === 403) return 'invalid';
      if (status === 400 && /API_KEY_INVALID|API key not valid/i.test(body)) return 'invalid';
      if (status === 402) return 'exhausted';
      if (status === 429) return /PerDay|per day|daily/i.test(body) ? 'exhausted' : 'cooldown';
      if (status === 408 || status >= 500) return 'retry';
      return 'other';
    },
    cooldownMs(body, headers, now) {
      const header = parseRetryAfter(headers, now);
      if (header !== undefined) return header;
      const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body);
      return m ? Math.round(Number(m[1]) * 1000) : undefined;
    },
    // retryDelay in a quota error is a short per-minute hint, not the daily reset: unknown.
    exhaustedResetMs: () => undefined,
  };
}
