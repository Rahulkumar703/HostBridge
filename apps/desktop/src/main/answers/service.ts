import { randomUUID } from 'node:crypto';
import {
  describeFailure,
  type AnswerContext,
  type AnswerEvent,
  type AnswerProviderId,
  type FailureInfo,
  type FailureKind,
} from '@hostbridge/shared';
import { resolveCatalog, type AnswerCatalog } from './catalog';
import type { AnswerKeyManager } from './keys';
import {
  ANSWER_MAX_OUTPUT_TOKENS,
  buildPrompt,
  HISTORY_MAX_PAIRS,
  type HistoryItem,
} from './prompt';
import { createGeminiProvider } from './providers/gemini';
import { createOpenAiCompatProvider } from './providers/openai-compat';
import {
  ProviderHttpError,
  type AnswerProvider,
  type AnswerRequest,
  type FetchLike,
  type RateLimitInfo,
} from './providers/types';

/**
 * Runs one answer at a time (RA-07) through the user's providers and keys (RA-21 to RA-26).
 * Timers exist only while an answer is running. Nothing but status codes, class names and timings
 * is logged: never the question, the answer, the context or a key (RA-13).
 */

export const BATCH_MS = 80;
/** No first words after this long: give up on this key and move on. */
export const FIRST_TOKEN_TIMEOUT_MS = 8_000;
/** Silence this long in the middle of an answer counts as a broken stream. */
export const STALL_TIMEOUT_MS = 15_000;
/** The whole answer, across every key and provider. */
export const TOTAL_TIMEOUT_MS = 30_000;
export const RETRY_JITTER_MIN_MS = 200;
export const RETRY_JITTER_MAX_MS = 800;

export interface AnswerServiceDeps {
  fetch: FetchLike;
  keys: Record<AnswerProviderId, AnswerKeyManager>;
  getContext(): AnswerContext;
  getProviderOrder(): readonly AnswerProviderId[];
  send(event: AnswerEvent): void;
  log(message: string, fields?: Record<string, string | number>): void;
  catalog?: AnswerCatalog;
  /** Replace the adapters (tests). */
  providers?: Partial<Record<AnswerProviderId, AnswerProvider>>;
  now?: () => number;
  random?: () => number;
  newId?: () => string;
  batchMs?: number;
  firstTokenTimeoutMs?: number;
  stallTimeoutMs?: number;
  totalTimeoutMs?: number;
}

export interface AnswerService {
  /** Starts an answer for `question`, cancelling a running one. Resolves when it has ended. */
  answer(question: string): Promise<void>;
  /** Aborts the running answer, if any. */
  cancel(): void;
  /** Forgets the question-and-answer history (call when the call ends). */
  clearHistory(): void;
  /** Cancel and forget everything. */
  dispose(): void;
}

class EmptyAnswerError extends Error {}
class MidStreamError extends Error {}
class StreamTimeoutError extends Error {}

type AttemptResult = 'done' | 'aborted' | 'failed' | 'next-key' | 'next-provider';

/** Kinds that say "the service or the network is at fault", not "the key is". */
const TRANSIENT: readonly FailureKind[] = ['server', 'offline', 'timeout', 'empty'];

interface Running {
  controller: AbortController;
  ctx?: AnswerRun;
}

/** What one answer knows about itself: whether the page has a card yet and how it failed so far. */
interface AnswerRun {
  id: string;
  started: boolean;
  ended: boolean;
  failures: { kind: FailureKind; provider: AnswerProviderId }[];
}

export function createAnswerService(deps: AnswerServiceDeps): AnswerService {
  const now = deps.now ?? Date.now;
  const random = deps.random ?? Math.random;
  const newId = deps.newId ?? randomUUID;
  const batchMs = deps.batchMs ?? BATCH_MS;
  const firstTokenMs = deps.firstTokenTimeoutMs ?? FIRST_TOKEN_TIMEOUT_MS;
  const stallMs = deps.stallTimeoutMs ?? STALL_TIMEOUT_MS;
  const totalMs = deps.totalTimeoutMs ?? TOTAL_TIMEOUT_MS;
  const catalog = deps.catalog ?? resolveCatalog();
  const providers: Partial<Record<AnswerProviderId, AnswerProvider>> = deps.providers ?? {
    gemini: createGeminiProvider(deps.fetch),
    groq: createOpenAiCompatProvider('groq', deps.fetch),
  };
  let history: HistoryItem[] = [];
  let current: Running | null = null;

  /** Waits `ms` or until aborted. The timer exists only for that wait. */
  function sleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      if (signal.aborted) return resolve();
      const done = (): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal.addEventListener('abort', done, { once: true });
    });
  }

  /** One streaming call. Returns the full answer text; throws on any failure. */
  async function streamOnce(
    provider: AnswerProvider,
    keyLabel: string,
    secret: string,
    request: AnswerRequest,
    ctx: AnswerRun,
    question: string,
    signal: AbortSignal,
    onLimits?: (info: RateLimitInfo) => void,
  ): Promise<string> {
    const id = ctx.id;
    if (signal.aborted) return '';
    const sentAt = now();
    const attempt = new AbortController();
    const onAbort = (): void => attempt.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    let timedOut = false;
    // The timer is re-armed for every piece: the first has the short limit, later ones the stall limit.
    let firstTokenTimer: ReturnType<typeof setTimeout> | undefined;
    const arm = (ms: number): void => {
      clearTimeout(firstTokenTimer);
      firstTokenTimer = setTimeout(() => {
        timedOut = true;
        attempt.abort();
      }, ms);
    };
    arm(firstTokenMs);
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    let buffer = '';
    let answer = '';
    let started = false;

    const flush = (): void => {
      flushTimer = undefined;
      if (buffer && !signal.aborted) {
        deps.send({ type: 'delta', id, text: buffer });
        buffer = '';
      }
    };

    // A provider that ignores its abort signal must not be able to hang the answer.
    const aborted = new Promise<never>((_resolve, reject) => {
      attempt.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    });
    aborted.catch(() => undefined);
    const iterator = provider
      .stream(request, secret, attempt.signal, onLimits)
      [Symbol.asyncIterator]();

    try {
      for (;;) {
        const pending = iterator.next();
        pending.catch(() => undefined);
        const step = await Promise.race([pending, aborted]);
        if (step.done) break;
        const piece = step.value;
        arm(stallMs);
        if (signal.aborted) return answer;
        const first = !started;
        if (first) {
          started = true;
          ctx.started = true;
          // Time from sending the request to the first word, to see where a slow answer waits.
          deps.log('answers.first-word', { provider: provider.id, ms: now() - sentAt });
          deps.send({
            type: 'started',
            id,
            question,
            provider: provider.id,
            model: request.model,
            keyLabel,
          });
        }
        buffer += piece;
        answer += piece;
        if (first)
          flush(); // the first words go out at once; later ones in batches
        else flushTimer ??= setTimeout(flush, batchMs);
      }
      if (signal.aborted) return answer;
      if (!started) throw new EmptyAnswerError();
      clearTimeout(flushTimer);
      flush();
      return answer;
    } catch (error) {
      if (signal.aborted) return answer;
      if (started && !(error instanceof EmptyAnswerError)) throw new MidStreamError();
      if (timedOut) throw new StreamTimeoutError();
      throw error;
    } finally {
      void Promise.resolve(iterator.return?.()).catch(() => undefined);
      clearTimeout(firstTokenTimer);
      clearTimeout(flushTimer);
      signal.removeEventListener('abort', onAbort);
    }
  }

  async function safeReport(
    manager: AnswerKeyManager,
    id: string,
    failure: Parameters<AnswerKeyManager['report']>[1],
  ): Promise<void> {
    try {
      await manager.report(id, failure);
    } catch {
      deps.log('answers.key.report.failed');
    }
  }

  async function safeRecord(
    manager: AnswerKeyManager,
    id: string,
    limits?: RateLimitInfo,
  ): Promise<void> {
    try {
      await manager.recordUse(id, limits);
    } catch {
      deps.log('answers.key.usage.failed');
    }
  }

  async function tryKey(
    provider: AnswerProvider,
    manager: AnswerKeyManager,
    key: { id: string; label: string; secret: string },
    request: AnswerRequest,
    ctx: AnswerRun,
    question: string,
    signal: AbortSignal,
  ): Promise<{ result: AttemptResult; answer?: string }> {
    let retried = false;
    let limits: RateLimitInfo | undefined;
    const note = (kind: FailureKind): void => {
      ctx.failures.push({ kind, provider: provider.id });
    };
    for (;;) {
      const t0 = now();
      try {
        const answer = await streamOnce(
          provider,
          key.label,
          key.secret,
          request,
          ctx,
          question,
          signal,
          (info) => (limits = info),
        );
        await safeRecord(manager, key.id, limits);
        if (signal.aborted) return { result: 'aborted' };
        deps.log('answers.attempt.ok', { provider: provider.id, ms: now() - t0 });
        return { result: 'done', answer };
      } catch (error) {
        if (signal.aborted) return { result: 'aborted' };
        if (error instanceof MidStreamError) {
          await safeRecord(manager, key.id, limits);
          deps.log('answers.attempt.midstream', { provider: provider.id, ms: now() - t0 });
          note('stalled');
          return { result: 'failed' };
        }
        if (error instanceof StreamTimeoutError) {
          deps.log('answers.attempt.timeout', { provider: provider.id, ms: now() - t0 });
          note('timeout');
          return { result: 'next-key' }; // a hung endpoint is not retried on the same key
        }
        const http = error instanceof ProviderHttpError ? error : null;
        const body = http?.body ?? '';
        const headers = http?.headers ?? new Headers();
        const cls = http
          ? provider.classify(http.status, body, headers)
          : error instanceof EmptyAnswerError
            ? 'other'
            : 'retry';
        deps.log('answers.attempt.failed', {
          provider: provider.id,
          status: http?.status ?? 0,
          class: cls,
          ms: now() - t0,
        });
        if (error instanceof EmptyAnswerError) note('empty');
        else if (!http) note('offline');
        else if (cls === 'invalid') note('key-invalid');
        else if (cls === 'exhausted') note('quota');
        else if (cls === 'cooldown') note('rate-limited');
        else if (http.status >= 500) note('server');
        else note('unknown');
        if (cls === 'cooldown') {
          const ms = provider.cooldownMs(body, headers, now());
          await safeReport(manager, key.id, {
            kind: 'cooldown',
            ...(ms !== undefined ? { ms } : {}),
          });
          return { result: 'next-key' };
        }
        if (cls === 'exhausted') {
          const resetInMs = provider.exhaustedResetMs(body, headers, now());
          await safeReport(manager, key.id, {
            kind: 'exhausted',
            ...(resetInMs !== undefined ? { resetInMs } : {}),
          });
          return { result: 'next-key' };
        }
        if (cls === 'invalid') {
          await safeReport(manager, key.id, { kind: 'invalid' });
          return { result: 'next-key' };
        }
        if (cls === 'retry') {
          if (retried) return { result: 'next-key' }; // not counted against the key
          retried = true;
          await sleep(
            RETRY_JITTER_MIN_MS + random() * (RETRY_JITTER_MAX_MS - RETRY_JITTER_MIN_MS),
            signal,
          );
          continue;
        }
        return { result: 'next-provider' };
      }
    }
  }

  /** The one terminal event of an answer (plus the status), sent at most once. */
  function fail(ctx: AnswerRun, info: FailureInfo, status: 'idle' | 'unavailable' | 'none'): void {
    if (ctx.ended) return;
    ctx.ended = true;
    const message = describeFailure(info)?.message ?? 'The answer was cancelled.'; // aborted: the page shows none
    const extra: { kind: typeof info.kind; provider?: AnswerProviderId; retryMinutes?: number } = {
      kind: info.kind,
    };
    if (info.provider === 'gemini' || info.provider === 'groq') extra.provider = info.provider;
    if (info.retryMinutes !== undefined) extra.retryMinutes = info.retryMinutes;
    deps.log('answers.failed', { kind: info.kind });
    deps.send({ type: 'failed', id: ctx.id, message, ...extra });
    if (status === 'unavailable')
      deps.send({ type: 'status', state: 'unavailable', message, ...extra });
    else if (status === 'idle') deps.send({ type: 'status', state: 'idle' });
  }

  /** Why no key could answer: never raw provider text, only a kind. */
  async function unavailableInfo(
    order: readonly AnswerProviderId[],
    ctx: AnswerRun,
  ): Promise<FailureInfo> {
    let anyKeys = false;
    let next: number | null = null;
    for (const p of order) {
      const manager = deps.keys[p];
      if (await manager.hasKeys()) anyKeys = true;
      const at = await manager.nextAvailableAt();
      if (at !== null && (next === null || at < next)) next = at;
    }
    if (!anyKeys) return { kind: 'no-keys' };
    const transient = ctx.failures.find((f) => TRANSIENT.includes(f.kind));
    if (transient) return { kind: transient.kind, provider: transient.provider };
    if (next !== null) {
      return {
        kind: 'all-keys-out',
        retryMinutes: Math.max(1, Math.ceil((next - now()) / 60_000)),
      };
    }
    const invalid = ctx.failures.find((f) => f.kind === 'key-invalid');
    if (invalid && ctx.failures.every((f) => f.kind === 'key-invalid')) {
      return { kind: 'key-invalid', provider: invalid.provider };
    }
    const other = ctx.failures.at(-1);
    if (other) return { kind: other.kind, provider: other.provider };
    return { kind: 'no-keys' }; // keys exist but none is turned on
  }

  async function run(question: string, signal: AbortSignal, ctx: AnswerRun): Promise<void> {
    const id = ctx.id;
    const order = deps.getProviderOrder().filter((p) => providers[p] !== undefined);
    const prompt = buildPrompt({ context: deps.getContext(), history, question });
    // Sizes only, never the text.
    if (prompt.trimmed) {
      deps.log('answers.context.trimmed', {
        resumeFrom: prompt.trimmed.resume.from,
        resumeTo: prompt.trimmed.resume.to,
        projectFrom: prompt.trimmed.project.from,
        projectTo: prompt.trimmed.project.to,
      });
    }
    for (const name of order) {
      const provider = providers[name];
      if (!provider) continue;
      const manager = deps.keys[name];
      const entry = catalog[name];
      const request: AnswerRequest = {
        model: entry.model,
        baseUrl: entry.baseUrl,
        system: prompt.system,
        turns: prompt.turns,
        maxOutputTokens: ANSWER_MAX_OUTPUT_TOKENS,
        ...(entry.reasoningEffort ? { reasoningEffort: entry.reasoningEffort } : {}),
        ...(entry.reasoningTokenAllowance
          ? { reasoningTokenAllowance: entry.reasoningTokenAllowance }
          : {}),
      };
      const tried = new Set<string>(); // the same question moves on to the next key
      for (;;) {
        if (signal.aborted) return;
        const key = await manager.acquire(tried);
        if (signal.aborted) return;
        if (!key) break;
        tried.add(key.id);
        const out = await tryKey(provider, manager, key, request, ctx, question, signal);
        if (out.result === 'aborted') return;
        if (out.result === 'done') {
          ctx.ended = true;
          deps.send({ type: 'done', id });
          history = [...history, { question, answer: out.answer ?? '' }].slice(-HISTORY_MAX_PAIRS);
          deps.send({ type: 'status', state: 'idle' });
          return;
        }
        if (out.result === 'failed') {
          // Words already shown stay on the card; the page adds the "stopped part way" note.
          fail(ctx, { kind: 'stalled', provider: provider.id }, 'idle');
          return;
        }
        if (out.result === 'next-provider') break;
      }
    }
    if (signal.aborted) return;
    const info = await unavailableInfo(order, ctx);
    if (signal.aborted) return;
    const global =
      info.kind === 'no-keys' || info.kind === 'all-keys-out' || info.kind === 'key-invalid';
    fail(ctx, info, global ? 'unavailable' : 'idle');
  }

  return {
    async answer(question) {
      const text = question.trim();
      if (!text) return;
      current?.controller.abort(); // a new question cancels the running one
      const mine: Running = { controller: new AbortController() };
      current = mine;
      deps.send({ type: 'status', state: 'answering' });
      const ctx: AnswerRun = { id: newId(), started: false, ended: false, failures: [] };
      mine.ctx = ctx;
      let totalTimedOut = false;
      const total = setTimeout(() => {
        totalTimedOut = true;
        mine.controller.abort();
      }, totalMs);
      try {
        await run(text, mine.controller.signal, ctx);
      } catch {
        deps.log('answers.run.error');
        fail(ctx, { kind: 'unknown' }, mine.controller.signal.aborted ? 'none' : 'idle');
      } finally {
        clearTimeout(total);
        // Whatever happened, the card never stays "answering": it always gets one end.
        if (!ctx.ended) {
          if (totalTimedOut) {
            fail(ctx, { kind: ctx.started ? 'stalled' : 'timeout' }, 'idle');
          } else if (ctx.started) {
            fail(ctx, { kind: 'aborted' }, 'none'); // cancelled or replaced by a newer question
          }
        }
        if (current === mine) current = null;
      }
    },
    cancel() {
      if (!current) return;
      current.controller.abort();
      current = null;
      deps.send({ type: 'status', state: 'idle' });
    },
    clearHistory() {
      history = [];
    },
    dispose() {
      current?.controller.abort();
      current = null;
      history = [];
    },
  };
}
