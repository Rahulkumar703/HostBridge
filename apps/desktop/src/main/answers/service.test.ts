import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_ANSWER_CONTEXT, type AnswerEvent, type AnswerProviderId } from '@hostbridge/shared';
import type { AnswerKeyManager, KeyFailure } from './keys';
import type { FetchLike } from './providers/types';
import { createAnswerService } from './service';

const QUESTION = 'What is your SECRET-QUESTION experience?';

interface FakeKey {
  id: string;
  label: string;
  secret: string;
  state: 'ready' | 'cooldown' | 'exhausted' | 'invalid';
  until?: number;
}

/** In-memory stand-in for the key manager (the real one is covered in keys.test.ts). */
function fakeManager(keys: FakeKey[], now: () => number) {
  const reports: { id: string; failure: KeyFailure }[] = [];
  const manager: AnswerKeyManager = {
    views: async () => [],
    add: async () => undefined,
    rename: async () => undefined,
    remove: async () => undefined,
    setEnabled: async () => undefined,
    move: async () => undefined,
    recheck: async () => undefined,
    onChange: () => () => undefined,
    acquire: async (skip) => {
      const k = keys.find((x) => x.state === 'ready' && !skip?.has(x.id));
      return k ? { id: k.id, label: k.label, secret: k.secret } : null;
    },
    hasKeys: async () => keys.length > 0,
    report: async (id, failure) => {
      reports.push({ id, failure });
      const k = keys.find((x) => x.id === id);
      if (!k) return;
      k.state = failure.kind;
      if (failure.kind === 'cooldown') k.until = now() + (failure.ms ?? 60_000);
      if (failure.kind === 'exhausted') k.until = now() + (failure.resetInMs ?? 3_600_000);
    },
    recordUse: async () => undefined,
    setRotation: () => undefined,
    nextAvailableAt: async () => {
      const times = keys.flatMap((k) =>
        k.until !== undefined && k.state !== 'ready' ? [k.until] : [],
      );
      return times.length > 0 ? Math.min(...times) : null;
    },
  };
  return { manager, reports };
}

const key = (id: string, secret: string, label = id): FakeKey => ({
  id,
  label,
  secret,
  state: 'ready',
});

const gem = (t: string): string =>
  `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })}\r\n\r\n`;
const grq = (t: string): string =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`;

interface Call {
  provider: AnswerProviderId;
  key: string;
  body: string;
  signal: AbortSignal;
}

function setup(
  handler: (call: Call) => Response | Promise<Response>,
  keys: { gemini: FakeKey[]; groq: FakeKey[] },
) {
  const events: AnswerEvent[] = [];
  const logs: string[] = [];
  const calls: Call[] = [];
  const now = (): number => Date.now();
  const g = fakeManager(keys.gemini, now);
  const q = fakeManager(keys.groq, now);
  const fetchFn: FetchLike = async (url, init) => {
    const provider: AnswerProviderId = url.includes('generativelanguage') ? 'gemini' : 'groq';
    const secret = init.headers['x-goog-api-key'] ?? init.headers.authorization?.slice(7) ?? '';
    const call: Call = { provider, key: secret, body: init.body, signal: init.signal };
    calls.push(call);
    return handler(call);
  };
  const service = createAnswerService({
    fetch: fetchFn,
    keys: { gemini: g.manager, groq: q.manager },
    getContext: () => ({ ...EMPTY_ANSWER_CONTEXT, introduction: 'SECRET-INTRO' }),
    getProviderOrder: () => ['gemini', 'groq'],
    send: (e) => events.push(e),
    log: (m, f) => logs.push(`${m} ${JSON.stringify(f ?? {})}`),
    now,
    random: () => 0,
    newId: (() => {
      let i = 0;
      return () => `answer-${String(++i)}`;
    })(),
  });
  return { service, events, logs, calls, gemini: g, groq: q };
}

const types = (events: AnswerEvent[]): string[] => events.map((e) => e.type);
const text = (events: AnswerEvent[]): string =>
  events.flatMap((e) => (e.type === 'delta' ? [e.text] : [])).join('');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('answer service', () => {
  it('streams an answer: started with provider, model and key name, deltas, done', async () => {
    const { service, events, calls } = setup(() => new Response(gem('Hello ') + gem('world')), {
      gemini: [key('k1', 'GKEY-ONE-1234', 'Account 1')],
      groq: [],
    });
    await service.answer(QUESTION);
    expect(events[0]).toEqual({ type: 'status', state: 'answering' });
    expect(events[1]).toEqual({
      type: 'started',
      id: 'answer-1',
      question: QUESTION,
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      keyLabel: 'Account 1',
    });
    expect(text(events)).toBe('Hello world');
    expect(types(events).slice(-2)).toEqual(['done', 'status']);
    expect(calls).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0); // nothing left running
  });

  it('sends the first piece at once and later pieces in about 80 ms batches', async () => {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    const enc = new TextEncoder();
    const { service, events } = setup(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(c) {
              controller = c;
            },
          }),
        ),
      { gemini: [key('k1', 'GKEY-ONE-1234')], groq: [] },
    );
    const done = service.answer(QUESTION);
    await vi.advanceTimersByTimeAsync(0);
    controller?.enqueue(enc.encode(gem('A')));
    await vi.advanceTimersByTimeAsync(0);
    expect(text(events)).toBe('A');
    controller?.enqueue(enc.encode(gem('B') + gem('C') + gem('D')));
    await vi.advanceTimersByTimeAsync(79);
    expect(text(events)).toBe('A');
    await vi.advanceTimersByTimeAsync(1);
    expect(
      events.filter((e) => e.type === 'delta').map((e) => e.type === 'delta' && e.text),
    ).toEqual(['A', 'BCD']);
    controller?.close();
    await done;
    expect(types(events)).toContain('done');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('on 429 puts the key in cooldown for Retry-After and retries the same question on the next key', async () => {
    const { service, events, calls, gemini } = setup(
      (c) =>
        c.key === 'GKEY-ONE-1234'
          ? new Response('{}', { status: 429, headers: { 'retry-after': '30' } })
          : new Response(gem('ok')),
      { gemini: [key('k1', 'GKEY-ONE-1234'), key('k2', 'GKEY-TWO-1234', 'Second')], groq: [] },
    );
    await service.answer(QUESTION);
    expect(gemini.reports).toEqual([{ id: 'k1', failure: { kind: 'cooldown', ms: 30_000 } }]);
    expect(calls.map((c) => c.key)).toEqual(['GKEY-ONE-1234', 'GKEY-TWO-1234']);
    expect(calls[1]?.body).toBe(calls[0]?.body);
    const started = events.find((e) => e.type === 'started');
    expect(started).toMatchObject({ keyLabel: 'Second' });
    expect(text(events)).toBe('ok');
  });

  it('on a used-up daily quota marks the key exhausted and moves on at once', async () => {
    const { service, gemini, calls } = setup(
      (c) =>
        c.key === 'GKEY-ONE-1234'
          ? new Response('{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}', {
              status: 429,
            })
          : new Response(gem('ok')),
      { gemini: [key('k1', 'GKEY-ONE-1234'), key('k2', 'GKEY-TWO-1234')], groq: [] },
    );
    await service.answer(QUESTION);
    expect(gemini.reports).toEqual([{ id: 'k1', failure: { kind: 'exhausted' } }]);
    expect(calls).toHaveLength(2);
  });

  it('on 401 marks the key invalid and tries the next one', async () => {
    const { service, gemini, events } = setup(
      (c) =>
        c.key === 'GKEY-ONE-1234' ? new Response('', { status: 401 }) : new Response(gem('ok')),
      { gemini: [key('k1', 'GKEY-ONE-1234'), key('k2', 'GKEY-TWO-1234')], groq: [] },
    );
    await service.answer(QUESTION);
    expect(gemini.reports).toEqual([{ id: 'k1', failure: { kind: 'invalid' } }]);
    expect(text(events)).toBe('ok');
  });

  it('on 5xx retries the same key once after a short delay, then moves on without blaming the key', async () => {
    const { service, gemini, calls, events } = setup(
      (c) =>
        c.key === 'GKEY-ONE-1234' ? new Response('', { status: 503 }) : new Response(gem('ok')),
      { gemini: [key('k1', 'GKEY-ONE-1234'), key('k2', 'GKEY-TWO-1234')], groq: [] },
    );
    const done = service.answer(QUESTION);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(199);
    expect(calls).toHaveLength(1); // jitter (random = 0 gives 200 ms)
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(calls.map((c) => c.key)).toEqual(['GKEY-ONE-1234', 'GKEY-ONE-1234', 'GKEY-TWO-1234']);
    expect(gemini.reports).toEqual([]);
    expect(text(events)).toBe('ok');
  });

  it('treats a network error like a server error', async () => {
    let first = true;
    const { service, calls, events } = setup(
      () => {
        if (first) {
          first = false;
          throw new TypeError('fetch failed');
        }
        return new Response(gem('ok'));
      },
      { gemini: [key('k1', 'GKEY-ONE-1234')], groq: [] },
    );
    const done = service.answer(QUESTION);
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(calls).toHaveLength(2);
    expect(text(events)).toBe('ok');
  });

  it('falls back to the next provider when every key of the first is out', async () => {
    const { service, events, calls } = setup(
      (c) =>
        c.provider === 'gemini'
          ? new Response('', { status: 403 })
          : new Response(grq('from groq')),
      { gemini: [key('g1', 'GKEY-ONE-1234')], groq: [key('q1', 'gsk_QKEY1234', 'Groq 1')] },
    );
    await service.answer(QUESTION);
    expect(calls.map((c) => c.provider)).toEqual(['gemini', 'groq']);
    expect(events.find((e) => e.type === 'started')).toMatchObject({
      provider: 'groq',
      model: 'openai/gpt-oss-20b',
      keyLabel: 'Groq 1',
    });
    expect(text(events)).toBe('from groq');
  });

  it('says plainly which providers are out and when the first key returns', async () => {
    const { service, events } = setup(
      () =>
        new Response('{"raw":"PROVIDER-RAW-ERROR"}', {
          status: 429,
          headers: { 'retry-after': '120' },
        }),
      { gemini: [key('g1', 'GKEY-ONE-1234')], groq: [key('q1', 'gsk_QKEY1234')] },
    );
    await service.answer(QUESTION);
    const failed = events.find((e) => e.type === 'failed');
    expect(failed).toMatchObject({ type: 'failed', id: 'answer-1' });
    const message = failed?.type === 'failed' ? failed.message : '';
    expect(failed).toMatchObject({ kind: 'all-keys-out', retryMinutes: 2 });
    expect(message).toContain('out of quota');
    expect(message).toContain('2 min');
    expect(message).not.toContain('PROVIDER-RAW-ERROR');
    expect(events[events.length - 1]).toMatchObject({ type: 'status', state: 'unavailable' });
  });

  it('asks for a key when none is saved', async () => {
    const { service, events, calls } = setup(() => new Response(''), { gemini: [], groq: [] });
    await service.answer(QUESTION);
    expect(calls).toHaveLength(0);
    expect(events.find((e) => e.type === 'failed')).toMatchObject({ kind: 'no-keys' });
  });

  describe('failures always end the answer with a plain kind', () => {
    const one = (): { gemini: FakeKey[]; groq: FakeKey[] } => ({
      gemini: [key('g1', 'GKEY-ONE-1234')],
      groq: [],
    });
    const failedOf = (events: AnswerEvent[]) => events.filter((e) => e.type === 'failed');
    const lastStatus = (events: AnswerEvent[]) => events[events.length - 1];

    it('a rejected key (401) says the key was rejected', async () => {
      const { service, events, gemini } = setup(
        () => new Response('{"x":"RAW"}', { status: 401 }),
        one(),
      );
      await service.answer(QUESTION);
      expect(failedOf(events)).toHaveLength(1);
      expect(failedOf(events)[0]).toMatchObject({ kind: 'key-invalid', provider: 'gemini' });
      expect(gemini.reports[0]?.failure.kind).toBe('invalid');
      expect(lastStatus(events)).toMatchObject({ type: 'status', state: 'unavailable' });
    });

    it('a server error (500) is retried once, then reported as a server problem', async () => {
      const { service, events, calls } = setup(() => new Response('boom', { status: 503 }), one());
      const done = service.answer(QUESTION);
      await vi.advanceTimersByTimeAsync(2000);
      await done;
      expect(calls).toHaveLength(2);
      expect(failedOf(events)[0]).toMatchObject({ kind: 'server', provider: 'gemini' });
      expect(lastStatus(events)).toEqual({ type: 'status', state: 'idle' });
    });

    it('being offline (fetch throws) is reported as offline and never shows the raw error', async () => {
      const { service, events } = setup(() => {
        throw new TypeError('fetch failed ECONNRESET 10.0.0.1');
      }, one());
      const done = service.answer(QUESTION);
      await vi.advanceTimersByTimeAsync(2000);
      await done;
      const f = failedOf(events)[0];
      expect(f).toMatchObject({ kind: 'offline' });
      expect(JSON.stringify(events)).not.toContain('ECONNRESET');
    });

    it('a quota error moves to the next key, which answers', async () => {
      const { service, events, calls } = setup(
        (c) =>
          c.key === 'GKEY-ONE-1234'
            ? new Response('{"error":{"status":"RESOURCE_EXHAUSTED"}}', { status: 429 })
            : new Response(gem('ok')),
        { gemini: [key('g1', 'GKEY-ONE-1234'), key('g2', 'GKEY-TWO-5678')], groq: [] },
      );
      await service.answer(QUESTION);
      expect(calls.map((c) => c.key)).toEqual(['GKEY-ONE-1234', 'GKEY-TWO-5678']);
      expect(text(events)).toBe('ok');
      expect(failedOf(events)).toHaveLength(0);
    });

    it('a stream that never sends a word times out after the first-word limit and fails over', async () => {
      const { service, events, calls } = setup(
        (c) =>
          c.key === 'GKEY-ONE-1234'
            ? new Response(new ReadableStream<Uint8Array>({ start() {} })) // hangs
            : new Response(gem('second key')),
        { gemini: [key('g1', 'GKEY-ONE-1234'), key('g2', 'GKEY-TWO-5678')], groq: [] },
      );
      const done = service.answer(QUESTION);
      await vi.advanceTimersByTimeAsync(8_100);
      await done;
      expect(calls[0]?.signal.aborted).toBe(true);
      expect(text(events)).toBe('second key');
      expect(types(events)).toContain('done');
    });

    it('a hung provider on every key ends in a timeout failure, not "answering" forever', async () => {
      const { service, events } = setup(
        () => new Response(new ReadableStream<Uint8Array>({ start() {} })),
        one(),
      );
      const done = service.answer(QUESTION);
      await vi.advanceTimersByTimeAsync(9_000);
      await done;
      expect(failedOf(events)[0]).toMatchObject({ kind: 'timeout', provider: 'gemini' });
      expect(vi.getTimerCount()).toBe(0);
    });

    it('a break in the middle keeps the partial text and fails with "stalled"', async () => {
      const enc = new TextEncoder();
      const { service, events } = setup(
        () =>
          new Response(
            new ReadableStream<Uint8Array>({
              start(ctrl) {
                ctrl.enqueue(enc.encode(gem('Half an ans')));
                setTimeout(() => ctrl.error(new Error('socket hang up')), 10);
              },
            }),
          ),
        one(),
      );
      const done = service.answer(QUESTION);
      await vi.advanceTimersByTimeAsync(500);
      await done;
      expect(text(events)).toBe('Half an ans');
      expect(failedOf(events)).toHaveLength(1);
      expect(failedOf(events)[0]).toMatchObject({ kind: 'stalled' });
      expect(JSON.stringify(events)).not.toContain('socket hang up');
    });

    it('the whole answer is cut off at the total limit', async () => {
      const enc = new TextEncoder();
      const { service, events } = setup(
        () =>
          new Response(
            new ReadableStream<Uint8Array>({
              start(ctrl) {
                ctrl.enqueue(enc.encode(gem('slow')));
                // keeps trickling so the stall limit never fires
                const tick = setInterval(() => ctrl.enqueue(enc.encode(gem('.'))), 5_000);
                setTimeout(() => clearInterval(tick), 60_000);
              },
            }),
          ),
        one(),
      );
      const done = service.answer(QUESTION);
      await vi.advanceTimersByTimeAsync(31_000);
      await done;
      expect(failedOf(events)[0]).toMatchObject({ kind: 'stalled' });
    });

    it('falls through Gemini to Groq when Gemini is down', async () => {
      const { service, events } = setup(
        (c) =>
          c.provider === 'gemini'
            ? new Response('x', { status: 400 })
            : new Response(grq('groq ok')),
        { gemini: [key('g1', 'GKEY-ONE-1234')], groq: [key('q1', 'gsk_QKEY1234')] },
      );
      await service.answer(QUESTION);
      expect(text(events)).toBe('groq ok');
      expect(failedOf(events)).toHaveLength(0);
    });

    it('logs only status classes, never a key or the question', async () => {
      const { service, logs } = setup(() => new Response('boom', { status: 401 }), one());
      await service.answer(QUESTION);
      const all = logs.join('\n');
      expect(all).not.toContain('GKEY-ONE-1234');
      expect(all).not.toContain('SECRET-QUESTION');
    });
  });

  it('a new question aborts the running one (single flight)', async () => {
    const { service, events, calls } = setup(
      (c) => {
        if (calls.length === 1) {
          // First call: an open stream that errors when aborted.
          return new Response(
            new ReadableStream<Uint8Array>({
              start(ctrl) {
                ctrl.enqueue(new TextEncoder().encode(gem('old')));
                c.signal.addEventListener('abort', () => ctrl.error(new Error('aborted')));
              },
            }),
          );
        }
        return new Response(gem('new'));
      },
      { gemini: [key('k1', 'GKEY-ONE-1234')], groq: [] },
    );
    const first = service.answer('First question?');
    await vi.advanceTimersByTimeAsync(0);
    expect(text(events)).toBe('old');
    const second = service.answer('Second question?');
    await Promise.all([first, second]);
    expect(calls[0]?.signal.aborted).toBe(true);
    expect(calls[1]?.signal.aborted).toBe(false);
    expect(events.filter((e) => e.type === 'done')).toEqual([{ type: 'done', id: 'answer-2' }]);
    // The replaced card gets a quiet end (kind aborted), so it never stays "answering".
    expect(events.filter((e) => e.type === 'failed')).toEqual([
      expect.objectContaining({ id: 'answer-1', kind: 'aborted' }),
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancel aborts the stream and leaves no timers', async () => {
    const { service, events, calls } = setup(
      (c) =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(ctrl) {
              c.signal.addEventListener('abort', () => ctrl.error(new Error('aborted')));
            },
          }),
        ),
      { gemini: [key('k1', 'GKEY-ONE-1234')], groq: [] },
    );
    const run = service.answer(QUESTION);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBeGreaterThan(0); // first-token timeout while waiting
    service.cancel();
    await run;
    expect(calls[0]?.signal.aborted).toBe(true);
    expect(events[events.length - 1]).toEqual({ type: 'status', state: 'idle' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('has no timers when idle', () => {
    setup(() => new Response(''), { gemini: [], groq: [] });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives the next question the recent history, and forgets it on clearHistory', async () => {
    const { service, calls } = setup(() => new Response(gem('First answer')), {
      gemini: [key('k1', 'GKEY-ONE-1234')],
      groq: [],
    });
    await service.answer('Question one?');
    await service.answer('Question two?');
    expect(calls[1]?.body).toContain('Question one?');
    expect(calls[1]?.body).toContain('First answer');
    service.clearHistory();
    await service.answer('Question three?');
    expect(calls[2]?.body).not.toContain('Question one?');
  });

  it('never logs the question, the answer, the context or a key', async () => {
    const { service, logs } = setup(
      (c) =>
        c.key === 'GKEY-ONE-1234'
          ? new Response('PROVIDER-RAW-ERROR', { status: 429 })
          : new Response(gem('SECRET-ANSWER')),
      { gemini: [key('k1', 'GKEY-ONE-1234'), key('k2', 'GKEY-TWO-1234')], groq: [] },
    );
    await service.answer(QUESTION);
    const all = logs.join('\n');
    expect(logs.length).toBeGreaterThan(0);
    for (const secret of [
      'SECRET-QUESTION',
      'SECRET-ANSWER',
      'SECRET-INTRO',
      'GKEY',
      'PROVIDER-RAW-ERROR',
    ]) {
      expect(all).not.toContain(secret);
    }
    expect(all).toContain('"status":429');
  });
});
