// Opt-in LIVE check of the real providers (speed, streaming format, error classes).
// Skipped unless HB_LIVE=1. Keys come only from the environment, never from the repo:
//   HB_LIVE=1 HB_GEMINI_KEY=... HB_GROQ_KEY=... pnpm exec vitest run src/main/answers/live.test.ts
// The context below is made-up sample text, not anyone's real data.
import { describe, expect, it } from 'vitest';
import { DEFAULT_ANSWER_CATALOG } from './catalog';
import { ANSWER_MAX_OUTPUT_TOKENS, buildPrompt } from './prompt';
import { createGeminiProvider } from './providers/gemini';
import { createOpenAiCompatProvider } from './providers/openai-compat';
import { ProviderHttpError } from './providers/types';
import type { AnswerProvider, FetchLike } from './providers/types';

const live = process.env.HB_LIVE === '1';
const fetchLike: FetchLike = (url, init) => fetch(url, init);

const CONTEXT = {
  instructions: 'Keep answers under 60 words. Friendly, confident, no filler.',
  introduction:
    'I am Alex Rivera, a full-stack developer with six years of experience, mostly TypeScript, React and Node.js. I like building reliable tools and mentoring juniors.',
  resume: [
    'Senior Software Engineer, Northwind Labs (2022 to now): led a team of four, rebuilt the billing service in Node.js and PostgreSQL, cut p95 latency from 900 ms to 220 ms.',
    'Software Engineer, Brightpath (2019 to 2022): built a React dashboard used by 20k users, introduced end-to-end tests with Playwright.',
    'Skills: TypeScript, React, Node.js, PostgreSQL, Docker, AWS, WebRTC basics.',
  ].join('\n'),
  project:
    'Project: a desktop calling app (Electron, React, LiveKit) for small teams: voice, video, multi-person screen share, low CPU use, glass-style UI, optional live subtitles.'.repeat(
      12,
    ),
};

const QUESTIONS = [
  'Can you tell me about a time you improved the performance of a system?',
  'Why did you choose PostgreSQL for the billing service?',
  'Aap apne current project ke baare mein bataiye, what was the hardest technical problem?',
];

interface Sample {
  firstTokenMs: number;
  totalMs: number;
  text: string;
}

async function timeOne(
  provider: AnswerProvider,
  model: string,
  baseUrl: string,
  key: string,
  question: string,
  extra: { reasoningEffort?: string; reasoningTokenAllowance?: number },
): Promise<Sample> {
  const prompt = buildPrompt({ context: CONTEXT, history: [], question });
  const start = performance.now();
  let firstTokenMs = -1;
  let text = '';
  for await (const piece of provider.stream(
    {
      model,
      baseUrl,
      system: prompt.system,
      turns: prompt.turns,
      maxOutputTokens: ANSWER_MAX_OUTPUT_TOKENS,
      ...extra,
    },
    key,
    new AbortController().signal,
  )) {
    if (firstTokenMs < 0 && piece.length > 0) firstTokenMs = performance.now() - start;
    text += piece;
  }
  return { firstTokenMs, totalMs: performance.now() - start, text };
}

const median = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? -1;

function suite(name: 'gemini' | 'groq', envName: string, provider: AnswerProvider): void {
  const key = process.env[envName];
  describe.skipIf(!live || !key)(`live ${name}`, () => {
    const entry = DEFAULT_ANSWER_CATALOG[name];
    const extra = {
      ...(entry.reasoningEffort ? { reasoningEffort: entry.reasoningEffort } : {}),
      ...(entry.reasoningTokenAllowance
        ? { reasoningTokenAllowance: entry.reasoningTokenAllowance }
        : {}),
    };

    it('streams an answer and reports first-token time', { timeout: 120_000 }, async () => {
      const samples: Sample[] = [];
      for (const question of QUESTIONS) {
        samples.push(
          await timeOne(provider, entry.model, entry.baseUrl, key ?? '', question, extra),
        );
      }
      const first = samples.map((s) => Math.round(s.firstTokenMs));
      const total = samples.map((s) => Math.round(s.totalMs));
      console.info(
        `[live ${name}] model=${entry.model} first-token ms=${first.join(',')} (median ${String(median(first))}) total ms=${total.join(',')} (median ${String(median(total))})`,
      );
      samples.forEach((s, i) =>
        console.info(
          `[live ${name}] Q${String(i + 1)} answer (${String(s.text.length)} chars): ${s.text.replace(/\s+/g, ' ').slice(0, 400)}`,
        ),
      );
      for (const s of samples) {
        expect(s.firstTokenMs).toBeGreaterThan(0);
        expect(s.text.trim().length).toBeGreaterThan(20);
      }
    });

    it('classifies a bad key as invalid', { timeout: 60_000 }, async () => {
      let caught: unknown;
      try {
        await timeOne(
          provider,
          entry.model,
          entry.baseUrl,
          'not-a-real-key',
          QUESTIONS[0] ?? '',
          extra,
        );
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ProviderHttpError);
      const err = caught as ProviderHttpError;
      console.info(
        `[live ${name}] bad key -> HTTP ${String(err.status)} class=${provider.classify(err.status, err.body, err.headers)}`,
      );
      expect(provider.classify(err.status, err.body, err.headers)).toBe('invalid');
    });
  });
}

suite('gemini', 'HB_GEMINI_KEY', createGeminiProvider(fetchLike));
suite('groq', 'HB_GROQ_KEY', createOpenAiCompatProvider('groq', fetchLike));

describe.skipIf(live)('live providers', () => {
  it('is skipped without HB_LIVE=1', () => {
    expect(live).toBe(false);
  });
});
