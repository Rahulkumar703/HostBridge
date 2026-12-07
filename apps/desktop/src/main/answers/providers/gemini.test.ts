import { describe, expect, it } from 'vitest';
import { createGeminiProvider, geminiChunkText } from './gemini';
import { ProviderHttpError, type AnswerRequest, type FetchLike } from './types';

const request: AnswerRequest = {
  model: 'gemini-test',
  baseUrl: 'https://example.test/v1beta',
  system: 'SYS',
  turns: [
    { role: 'user', text: 'old q' },
    { role: 'assistant', text: 'old a' },
    { role: 'user', text: 'new q' },
  ],
  maxOutputTokens: 250,
};

const chunk = (text: string, thought = false): string =>
  `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text, ...(thought ? { thought: true } : {}) }] } }] })}\r\n\r\n`;

describe('gemini provider', () => {
  it('posts to streamGenerateContent with the key in a header and reads the text pieces', async () => {
    let seen: { url: string; headers: Record<string, string>; body: unknown } | undefined;
    const fetchFn: FetchLike = async (url, init) => {
      seen = { url, headers: init.headers, body: JSON.parse(init.body) };
      return new Response(
        chunk('Hel') + chunk('hidden', true) + chunk('lo') + 'data: not json\n\n',
      );
    };
    const out: string[] = [];
    for await (const t of createGeminiProvider(fetchFn).stream(
      request,
      'KEY-123456',
      new AbortController().signal,
    ))
      out.push(t);
    expect(out).toEqual(['Hel', 'lo']);
    expect(seen?.url).toBe(
      'https://example.test/v1beta/models/gemini-test:streamGenerateContent?alt=sse',
    );
    expect(seen?.url).not.toContain('KEY-123456');
    expect(seen?.headers['x-goog-api-key']).toBe('KEY-123456');
    expect(seen?.body).toEqual({
      systemInstruction: { parts: [{ text: 'SYS' }] },
      contents: [
        { role: 'user', parts: [{ text: 'old q' }] },
        { role: 'model', parts: [{ text: 'old a' }] },
        { role: 'user', parts: [{ text: 'new q' }] },
      ],
      generationConfig: { maxOutputTokens: 250, thinkingConfig: { thinkingLevel: 'MINIMAL' } },
    });
  });

  it('throws ProviderHttpError with status, body and headers on a non-2xx reply', async () => {
    const fetchFn: FetchLike = async () =>
      new Response('{"error":{"status":"RESOURCE_EXHAUSTED"}}', {
        status: 429,
        headers: { 'retry-after': '12' },
      });
    const it2 = createGeminiProvider(fetchFn).stream(request, 'k', new AbortController().signal);
    const error = await it2[Symbol.asyncIterator]()
      .next()
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderHttpError);
    expect((error as ProviderHttpError).status).toBe(429);
    expect((error as ProviderHttpError).headers.get('retry-after')).toBe('12');
  });

  it('ignores chunks without text', () => {
    expect(geminiChunkText({ candidates: [{ finishReason: 'STOP' }] })).toBe('');
    expect(geminiChunkText(null)).toBe('');
  });

  describe('classify', () => {
    const p = createGeminiProvider(async () => new Response());
    const h = new Headers();
    it.each([
      [401, '', 'invalid'],
      [403, '', 'invalid'],
      [400, '{"details":[{"reason":"API_KEY_INVALID"}]}', 'invalid'],
      [400, 'bad field', 'other'],
      [402, '', 'exhausted'],
      [
        429,
        '{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}',
        'exhausted',
      ],
      [
        429,
        '{"violations":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel"}]}',
        'cooldown',
      ],
      [429, '', 'cooldown'],
      [500, '', 'retry'],
      [503, '', 'retry'],
      [404, '', 'other'],
    ] as const)('status %i body %j is %s', (status, body, expected) => {
      expect(p.classify(status, body, h)).toBe(expected);
    });

    it('reads the cooldown from Retry-After, then from retryDelay', () => {
      expect(p.cooldownMs('', new Headers({ 'retry-after': '30' }), 0)).toBe(30_000);
      expect(p.cooldownMs('{"retryDelay": "33s"}', h, 0)).toBe(33_000);
      expect(p.cooldownMs('', h, 0)).toBeUndefined();
    });
  });
});
