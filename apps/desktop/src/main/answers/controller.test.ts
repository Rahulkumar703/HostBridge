import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANSWER_CONTEXT_LIMITS,
  DEFAULT_ANSWER_SETTINGS,
  EMPTY_ANSWER_CONTEXT,
  type AnswerContext,
  type AnswerEvent,
  type AnswerProviderId,
  type AnswerSettings,
} from '@hostbridge/shared';
import type { AnswerSink } from '../subtitles/service';
import type { EncryptedStore } from './answers-store';
import { createAnswersController } from './controller';
import type { AnswerKeyManager } from './keys';
import type { AnswerProvider } from './providers/types';

const SECRET_CONTEXT = 'RESUME-SECRET-TEXT';
const KEY_SECRET = 'AIza-key-aaaaaaaaaaaaaaaa';
const ON: AnswerSettings = { ...DEFAULT_ANSWER_SETTINGS, enabled: true, autoAnswer: true };

function memoryStore<T>(initial: T): EncryptedStore<T> & { value: T } {
  const store = {
    value: initial,
    load: async () => store.value,
    save: async (v: T) => void (store.value = v),
  };
  return store;
}

function fakeManager(): AnswerKeyManager {
  return {
    views: vi.fn(async () => [
      { id: 'key-00000001', label: 'One', last4: 'aaaa', enabled: true, state: 'ready' as const },
    ]),
    add: vi.fn(async () => undefined),
    rename: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    setEnabled: vi.fn(async () => undefined),
    move: vi.fn(async () => undefined),
    recheck: vi.fn(async () => undefined),
    onChange: () => () => undefined,
    acquire: async () => ({ id: 'key-00000001', label: 'One', secret: KEY_SECRET }),
    hasKeys: async () => true,
    report: async () => undefined,
    recordUse: async () => undefined,
    nextAvailableAt: async () => null,
  };
}

/** A provider that answers "ok" at once, or hangs until aborted. */
function fakeProvider(hang: boolean, aborted: boolean[]): AnswerProvider {
  return {
    id: 'gemini',
    stream: async function* (_request, _key, signal) {
      if (hang) {
        await new Promise<void>((resolve) => {
          if (signal.aborted) return resolve();
          signal.addEventListener('abort', () => resolve(), { once: true });
        });
        aborted.push(signal.aborted);
        return;
      }
      yield 'ok';
    },
    classify: () => 'other',
    cooldownMs: () => undefined,
    exhaustedResetMs: () => undefined,
  };
}

function setup(opts: { settings?: AnswerSettings; hang?: boolean } = {}) {
  vi.useFakeTimers();
  const settingsStore = memoryStore<AnswerSettings>(opts.settings ?? DEFAULT_ANSWER_SETTINGS);
  const contextStore = memoryStore<AnswerContext>(EMPTY_ANSWER_CONTEXT);
  const events: AnswerEvent[] = [];
  const logs: string[] = [];
  const aborted: boolean[] = [];
  const sinks: (AnswerSink | null)[] = [];
  const managers = { gemini: fakeManager(), groq: fakeManager() } as Record<
    AnswerProviderId,
    AnswerKeyManager
  >;
  const controller = createAnswersController({
    fetch: vi.fn(),
    keys: managers,
    settingsStore,
    contextStore,
    subtitles: { setAnswering: (s) => void sinks.push(s) },
    send: (e) => void events.push(e),
    log: (m, f) => void logs.push(`${m} ${JSON.stringify(f ?? {})}`),
    serviceOverrides: {
      providers: { gemini: fakeProvider(opts.hang ?? false, aborted) },
      batchMs: 1,
    },
  });
  const sink = (): AnswerSink => {
    const s = sinks.at(-1);
    if (!s) throw new Error('no sink');
    return s;
  };
  return { controller, settingsStore, contextStore, events, logs, aborted, sinks, sink, managers };
}

const line = (sourceId: string, seq: number, text: string) => ({ sourceId, seq, text });

afterEach(() => {
  vi.useRealTimers();
});

describe('answers controller', () => {
  beforeEach(() => vi.useRealTimers());

  it('needs confirmation to turn answering on, and stays off without it', async () => {
    const t = setup();
    await expect(t.controller.setSettings(ON, false)).rejects.toThrow(/confirmation/);
    expect(t.settingsStore.value.enabled).toBe(false);
    expect(t.sinks).toEqual([]);
    await t.controller.setSettings(ON, true);
    expect(t.settingsStore.value.enabled).toBe(true);
    expect(t.sinks).toHaveLength(1);
    // Turning off needs no confirmation.
    await t.controller.setSettings(DEFAULT_ANSWER_SETTINGS, false);
    expect(t.sinks.at(-1)).toBeNull();
  });

  it('is write-only for context: only counts come back, nothing is logged', async () => {
    const t = setup();
    await t.controller.setContext({ ...EMPTY_ANSWER_CONTEXT, resume: SECRET_CONTEXT });
    expect(await t.controller.getContextLengths()).toEqual({
      introduction: 0,
      resume: SECRET_CONTEXT.length,
      project: 0,
      instructions: 0,
    });
    expect(JSON.stringify(await t.controller.getSettings())).not.toContain(SECRET_CONTEXT);
    expect(t.logs.join('\n')).not.toContain(SECRET_CONTEXT);
    await expect(
      t.controller.setContext({
        ...EMPTY_ANSWER_CONTEXT,
        resume: 'x'.repeat(ANSWER_CONTEXT_LIMITS.resume + 1),
      }),
    ).rejects.toThrow();
  });

  it.each([
    ['introduction', ANSWER_CONTEXT_LIMITS.introduction],
    ['resume', ANSWER_CONTEXT_LIMITS.resume],
    ['project', ANSWER_CONTEXT_LIMITS.project],
    ['instructions', ANSWER_CONTEXT_LIMITS.instructions],
  ] as const)(
    'setContext accepts %s at its cap and rejects one over, storing nothing',
    async (field, cap) => {
      const t = setup();
      await t.controller.setContext({ [field]: 'x'.repeat(cap) });
      expect(t.contextStore.value[field]).toHaveLength(cap);
      await expect(t.controller.setContext({ [field]: 'y'.repeat(cap + 1) })).rejects.toThrow();
      expect(t.contextStore.value[field]).toBe('x'.repeat(cap));
    },
  );

  it('getContext returns the saved fields (empty when none) and logs no text', async () => {
    const t = setup();
    expect(await t.controller.getContext()).toEqual(EMPTY_ANSWER_CONTEXT);
    await t.controller.setContext({ introduction: 'MY-INTRO-TEXT' });
    expect(await t.controller.getContext()).toEqual({
      ...EMPTY_ANSWER_CONTEXT,
      introduction: 'MY-INTRO-TEXT',
    });
    expect(t.logs.join('\n')).not.toContain('MY-INTRO-TEXT');
  });

  it('setContext keeps omitted fields, clears on empty string and rejects over-cap text', async () => {
    const t = setup();
    await t.controller.setContext({ resume: 'R', project: 'P' });
    await t.controller.setContext({ introduction: 'I' }); // resume and project untouched
    expect(t.contextStore.value).toEqual({
      ...EMPTY_ANSWER_CONTEXT,
      introduction: 'I',
      resume: 'R',
      project: 'P',
    });
    await t.controller.setContext({ resume: '' });
    expect(t.contextStore.value.resume).toBe('');
    expect(t.contextStore.value.project).toBe('P');
    await expect(
      t.controller.setContext({ instructions: 'x'.repeat(ANSWER_CONTEXT_LIMITS.instructions + 1) }),
    ).rejects.toThrow();
    expect(t.contextStore.value.instructions).toBe('');
    expect(await t.controller.getContextLengths()).toEqual({
      introduction: 1,
      resume: 0,
      project: 1,
      instructions: 0,
    });
  });

  it('passes key add, remove, enable, rename, move and recheck to the right provider', async () => {
    const t = setup();
    await t.controller.addKey({ provider: 'groq', label: 'Two', key: KEY_SECRET });
    await t.controller.removeKey({ provider: 'gemini', id: 'key-00000001' });
    await t.controller.enableKey({ provider: 'gemini', id: 'key-00000001', enabled: false });
    await t.controller.renameKey({ provider: 'gemini', id: 'key-00000001', label: 'New' });
    await t.controller.moveKey({ provider: 'gemini', id: 'key-00000001', direction: 'down' });
    await t.controller.recheckKeys('groq');
    expect(t.managers.groq.add).toHaveBeenCalledWith('Two', KEY_SECRET);
    expect(t.managers.gemini.remove).toHaveBeenCalledWith('key-00000001');
    expect(t.managers.gemini.setEnabled).toHaveBeenCalledWith('key-00000001', false);
    expect(t.managers.gemini.rename).toHaveBeenCalledWith('key-00000001', 'New');
    expect(t.managers.gemini.move).toHaveBeenCalledWith('key-00000001', 'down');
    expect(t.managers.groq.recheck).toHaveBeenCalled();
    expect(t.managers.gemini.add).not.toHaveBeenCalled();
    const views = await t.controller.getKeys('gemini');
    expect(JSON.stringify(views)).not.toContain(KEY_SECRET);
    await expect(
      t.controller.addKey({ provider: 'openai' as never, label: 'x', key: KEY_SECRET }),
    ).rejects.toThrow();
  });

  it('adds no timers while off or idle, and none after turning off', async () => {
    const t = setup();
    await t.controller.init();
    expect(vi.getTimerCount()).toBe(0);
    await t.controller.setSettings(ON, true);
    expect(vi.getTimerCount()).toBe(0); // on but idle
    await t.controller.setSettings(DEFAULT_ANSWER_SETTINGS, false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('answers a question line after the settle time and ignores a statement in questions mode', async () => {
    const t = setup();
    await t.controller.setSettings(ON, true);
    vi.useFakeTimers();
    t.sink().onLine(line('mic:a', 0, 'I like cats.'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.events.some((e) => e.type === 'started')).toBe(false);
    t.sink().onLine(line('mic:a', 1, 'What is your experience?'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.events.find((e) => e.type === 'started')).toMatchObject({
      question: 'What is your experience?',
    });
    expect(t.events.some((e) => e.type === 'done')).toBe(true);
  });

  it('autoAnswer off: no automatic answer, but "Answer this line" still works', async () => {
    const t = setup({ settings: { ...ON, autoAnswer: false, mode: 'every' } });
    await t.controller.init();
    t.sink().onLine(line('mic:a', 0, 'What is your experience?'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.events.some((e) => e.type === 'started')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    await t.controller.answerThis('mic:a:0');
    await vi.advanceTimersByTimeAsync(10);
    expect(t.events.find((e) => e.type === 'started')).toMatchObject({
      question: 'What is your experience?',
    });
  });

  it('answers every line in every mode', async () => {
    const t = setup({ settings: { ...ON, mode: 'every' } });
    await t.controller.init();
    t.sink().onLine(line('mic:a', 0, 'I like cats.'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.events.find((e) => e.type === 'started')).toMatchObject({ question: 'I like cats.' });
  });

  it('skips share sources when share audio is off, and keeps them when on', async () => {
    const off = setup({ settings: { ...ON, includeShareAudio: false } });
    await off.controller.init();
    off.sink().onLine(line('share:p1', 0, 'What is this?'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(off.events.some((e) => e.type === 'started')).toBe(false);
    await expect(off.controller.answerThis('share:p1:0')).rejects.toThrow();

    const on = setup({ settings: ON });
    await on.controller.init();
    on.sink().onLine(line('share:p1', 0, 'What is this?'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(on.events.some((e) => e.type === 'started')).toBe(true);
  });

  it('answerThis looks the text up in main by "sourceId:seq" and rejects unknown ids', async () => {
    const t = setup({ settings: { ...ON, mode: 'questions' } });
    await t.controller.init();
    t.sink().onLine(line('mic:a', 7, 'I like cats.'));
    await expect(t.controller.answerThis('mic:a:99')).rejects.toThrow();
    await t.controller.answerThis('mic:a:7');
    await vi.advanceTimersByTimeAsync(10);
    expect(t.events.find((e) => e.type === 'started')).toMatchObject({ question: 'I like cats.' });
  });

  it('keeps only a bounded number of recent lines', async () => {
    const t = setup({ settings: ON });
    await t.controller.init();
    for (let i = 0; i < 250; i++) t.sink().onLine(line('mic:a', i, 'statement'));
    await expect(t.controller.answerThis('mic:a:0')).rejects.toThrow();
    await expect(t.controller.answerThis('mic:a:249')).resolves.toBeUndefined();
  });

  it('aborts a running answer when a new candidate arrives, and on cancel', async () => {
    const t = setup({ settings: ON, hang: true });
    await t.controller.init();
    t.sink().onLine(line('mic:a', 0, 'What is one?'));
    await vi.advanceTimersByTimeAsync(700);
    t.sink().onLine(line('mic:a', 1, 'What is two?'));
    await vi.advanceTimersByTimeAsync(700);
    expect(t.aborted).toEqual([true]); // the first was aborted by the second
    await t.controller.cancel();
    await vi.advanceTimersByTimeAsync(10);
    expect(t.aborted).toEqual([true, true]);
  });

  it('drops pending lines and history when subtitles stop or answering is turned off', async () => {
    const t = setup({ settings: ON });
    await t.controller.init();
    t.sink().onLine(line('mic:a', 0, 'What is one?'));
    expect(vi.getTimerCount()).toBe(1); // the settle timer
    t.sink().onStop();
    expect(vi.getTimerCount()).toBe(0);
    await expect(t.controller.answerThis('mic:a:0')).rejects.toThrow();
    // Still enabled: the next line builds a fresh service.
    t.sink().onLine(line('mic:a', 1, 'What is two?'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.events.some((e) => e.type === 'started')).toBe(true);
    await t.controller.setSettings(DEFAULT_ANSWER_SETTINGS, false);
    expect(t.events.at(-1)).toEqual({ type: 'status', state: 'off' });
    expect(t.sinks.at(-1)).toBeNull();
  });
});
