import { describe, expect, it } from 'vitest';
import { createOpenAiCompatProvider, openAiChunkText } from './openai-compat';
import { parseDuration, ProviderHttpError, type AnswerRequest, type FetchLike } from './types';

const request: AnswerRequest = {
  model: 'openai/gpt-oss-20b',
  baseUrl: 'https://example.test/openai/v1',
  system: 'SYS',
  turns: [{ role: 'user', text: 'Q' }],
  maxOutputTokens: 250,
  reasoningEffort: 'low',
  reasoningTokenAllowance: 300,
};

const delta = (content: string): string =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

describe('openai-compatible provider', () => {
  it('posts chat/completions with a Bearer key and stops at [DONE]', async () => {
    let seen:
      { url: string; headers: Record<string, string>; body: Record<string, unknown> } | undefined;
    const fetchFn: FetchLike = async (url, init) => {
      seen = { url, headers: init.headers, body: JSON.parse(init.body) as Record<string, unknown> };
      return new Response(
        delta('Hi') +
          'data: {"choices":[{"delta":{"reasoning":"x"}}]}\n\n' +
          delta(' there') +
          'data: [DONE]\n\n' +
          delta('after'),
      );
    };
    const out: string[] = [];
    for await (const t of createOpenAiCompatProvider('groq', fetchFn).stream(
      request,
      'gsk_KEY12345',
      new AbortController().signal,
    ))
      out.push(t);
    expect(out).toEqual(['Hi', ' there']);
    expect(seen?.url).toBe('https://example.test/openai/v1/chat/completions');
    expect(seen?.headers.authorization).toBe('Bearer gsk_KEY12345');
    expect(seen?.body).toEqual({
      model: 'openai/gpt-oss-20b',
      stream: true,
      max_completion_tokens: 550,
      reasoning_effort: 'low',
      messages: [
        { role: 'system', content: 'SYS' },
        { role: 'user', content: 'Q' },
      ],
    });
  });

  it('throws ProviderHttpError on a non-2xx reply', async () => {
    const fetchFn: FetchLike = async () => new Response('nope', { status: 401 });
    const error = await createOpenAiCompatProvider('groq', fetchFn)
      .stream(request, 'k', new AbortController().signal)
      [Symbol.asyncIterator]()
      .next()
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderHttpError);
    expect((error as ProviderHttpError).status).toBe(401);
  });

  it('reads delta content only', () => {
    expect(openAiChunkText({ choices: [{ delta: { role: 'assistant' } }] })).toBe('');
    expect(openAiChunkText({ choices: [{ delta: { content: 'x' } }] })).toBe('x');
  });

  describe('classify', () => {
    const p = createOpenAiCompatProvider('groq', async () => new Response());
    const h = new Headers();
    it.each([
      [401, '', 'invalid'],
      [403, '', 'invalid'],
      [429, 'Rate limit reached ... on tokens per minute (TPM)', 'cooldown'],
      [429, 'Rate limit reached ... on tokens per day (TPD): Limit 100000', 'exhausted'],
      [429, '{"error":{"code":"insufficient_quota"}}', 'exhausted'],
      [502, '', 'retry'],
      [400, '', 'other'],
    ] as const)('status %i body %j is %s', (status, body, expected) => {
      expect(p.classify(status, body, h)).toBe(expected);
    });

    it('reads reset hints from Retry-After or "try again in"', () => {
      expect(p.cooldownMs('', new Headers({ 'retry-after': '2' }), 0)).toBe(2000);
      expect(p.exhaustedResetMs('Please try again in 1h2m3.5s.', h, 0)).toBe(3_723_500);
      expect(p.exhaustedResetMs('', h, 0)).toBeUndefined();
    });
  });

  it('parses durations', () => {
    expect(parseDuration('850ms')).toBe(850);
    expect(parseDuration('7.66s')).toBe(7660);
    expect(parseDuration('nothing')).toBeUndefined();
  });
});

describe('daily limit headers', () => {
  it('reports exact requests left from the reply headers', async () => {
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
        c.close();
      },
    });
    const fetchFn = async () =>
      new Response(body, {
        status: 200,
        headers: {
          'x-ratelimit-limit-requests': '1000',
          'x-ratelimit-remaining-requests': '970',
          'x-ratelimit-reset-requests': '2m59.5s',
        },
      });
    const provider = createOpenAiCompatProvider('groq', fetchFn);
    const seen: unknown[] = [];
    const request = {
      model: 'm',
      baseUrl: 'https://x',
      system: 's',
      turns: [],
      maxOutputTokens: 10,
    };
    for await (const _ of provider.stream(request, 'k', new AbortController().signal, (i) =>
      seen.push(i),
    )) {
      void _;
    }
    expect(seen).toEqual([{ limit: 1000, remaining: 970, resetMs: 179_500 }]);
  });
});
