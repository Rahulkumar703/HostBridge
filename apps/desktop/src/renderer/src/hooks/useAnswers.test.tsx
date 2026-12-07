// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnswerEvent, AnswerSettings, AnswersApi } from '@hostbridge/shared';
import { ANSWER_SETTINGS_CHANGED, reduceAnswers, useAnswers } from './useAnswers';

function fakeApi(enabled: boolean) {
  let listener: (e: AnswerEvent) => void = () => undefined;
  const off = vi.fn();
  const settings: AnswerSettings = {
    enabled,
    mode: 'questions',
    includeShareAudio: true,
    autoAnswer: false,
    providerOrder: ['gemini', 'groq'],
  };
  const api = {
    getSettings: vi.fn(async () => settings),
    onEvent: vi.fn((cb: (e: AnswerEvent) => void) => {
      listener = cb;
      return off;
    }),
    answerThis: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
  };
  return {
    api: api as unknown as AnswersApi,
    raw: api,
    off,
    settings,
    emit: (e: AnswerEvent) => act(() => listener(e)),
  };
}

const STARTED: AnswerEvent = {
  type: 'started',
  id: 'a1',
  question: 'Why?',
  provider: 'gemini',
  model: 'm',
  keyLabel: 'k',
};

afterEach(cleanup);

describe('useAnswers', () => {
  it('does not subscribe while subtitles are off or answering is disabled', async () => {
    const off = fakeApi(true);
    renderHook(() => useAnswers({ api: off.api, subtitlesOn: false, inCall: true }));
    expect(off.raw.getSettings).not.toHaveBeenCalled();
    expect(off.raw.onEvent).not.toHaveBeenCalled();
    const disabled = fakeApi(false);
    renderHook(() => useAnswers({ api: disabled.api, subtitlesOn: true, inCall: true }));
    await waitFor(() => expect(disabled.raw.getSettings).toHaveBeenCalled());
    expect(disabled.raw.onEvent).not.toHaveBeenCalled();
  });

  it('streams an answer, then unsubscribes and clears when subtitles go off', async () => {
    const f = fakeApi(true);
    const { result, rerender } = renderHook(
      ({ on }) => useAnswers({ api: f.api, subtitlesOn: on, inCall: true }),
      { initialProps: { on: true } },
    );
    await waitFor(() => expect(result.current.enabled).toBe(true));
    f.emit(STARTED);
    f.emit({ type: 'delta', id: 'a1', text: 'Hel' });
    f.emit({ type: 'delta', id: 'other', text: 'x' });
    f.emit({ type: 'delta', id: 'a1', text: 'lo' });
    expect(result.current.answers[0]).toMatchObject({ text: 'Hello', state: 'answering' });
    expect(result.current.busy).toBe(true);
    f.emit({ type: 'done', id: 'a1' });
    expect(result.current.answers[0]?.state).toBe('done');
    expect(result.current.busy).toBe(false);
    rerender({ on: false });
    expect(f.off).toHaveBeenCalledTimes(1);
    expect(result.current.answers).toEqual([]);
    expect(result.current.enabled).toBe(false);
  });

  it('keeps a failed message and re-reads the settings when they change', async () => {
    const f = fakeApi(false);
    const { result } = renderHook(() =>
      useAnswers({ api: f.api, subtitlesOn: true, inCall: true }),
    );
    await waitFor(() => expect(f.raw.getSettings).toHaveBeenCalledTimes(1));
    f.settings.enabled = true;
    act(() => {
      window.dispatchEvent(new Event(ANSWER_SETTINGS_CHANGED));
    });
    await waitFor(() => expect(result.current.enabled).toBe(true));
    f.emit(STARTED);
    f.emit({ type: 'failed', id: 'a1', message: 'Try again soon.' });
    expect(result.current.answers[0]).toMatchObject({
      state: 'failed',
      message: 'Try again soon.',
    });
  });

  it('cancel and dismiss remove one entry; a call end clears everything', async () => {
    const f = fakeApi(true);
    const { result, rerender } = renderHook(
      ({ inCall }) => useAnswers({ api: f.api, subtitlesOn: true, inCall }),
      { initialProps: { inCall: true } },
    );
    await waitFor(() => expect(result.current.enabled).toBe(true));
    f.emit(STARTED);
    act(() => result.current.cancel('a1'));
    expect(f.raw.cancel).toHaveBeenCalledTimes(1);
    expect(result.current.answers).toEqual([]);
    f.emit({ ...STARTED, id: 'a2' });
    f.emit({ ...STARTED, id: 'a3' });
    act(() => result.current.dismiss('a2'));
    expect(result.current.answers.map((a) => a.id)).toEqual(['a3']);
    rerender({ inCall: false });
    expect(result.current.answers).toEqual([]);
    expect(f.off).toHaveBeenCalled();
  });

  it('remembers the newest line, keeps 20 answers and copies finished ones only when asked', async () => {
    const f = fakeApi(true);
    const copyText = vi.fn(async () => undefined);
    const { result, rerender } = renderHook(
      ({ autoCopy }) =>
        useAnswers({
          api: f.api,
          subtitlesOn: true,
          inCall: true,
          newestLineId: () => 7,
          autoCopy,
          copyText,
        }),
      { initialProps: { autoCopy: false } },
    );
    await waitFor(() => expect(result.current.enabled).toBe(true));
    f.emit({ ...STARTED, id: 'c1' });
    f.emit({ type: 'delta', id: 'c1', text: 'Yes' });
    f.emit({ type: 'done', id: 'c1' });
    expect(result.current.answers[0]?.afterLineId).toBe(7);
    expect(copyText).not.toHaveBeenCalled();
    rerender({ autoCopy: true });
    expect(copyText).toHaveBeenCalledWith('Yes');
    f.emit({ type: 'status', state: 'idle' });
    expect(copyText).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 25; i++) f.emit({ ...STARTED, id: `n${i}` });
    expect(result.current.answers).toHaveLength(20);
    expect(result.current.answers[0]?.id).toBe('n5');
  });
});

describe('reduceAnswers failures', () => {
  const start = (id: string): AnswerEvent => ({
    type: 'started',
    id,
    question: 'Q?',
    provider: 'gemini',
    model: 'm',
    keyLabel: 'k',
  });
  const empty = { answers: [], status: null };
  const apply = (model: ReturnType<typeof reduceAnswers>, event: AnswerEvent) =>
    reduceAnswers(model, { type: 'event', event, afterLineId: null });

  it('keeps partial text and the kind on a failed card', () => {
    let m = apply(empty, start('a1'));
    m = apply(m, { type: 'delta', id: 'a1', text: 'Half' });
    m = apply(m, { type: 'failed', id: 'a1', message: 'x', kind: 'stalled', provider: 'gemini' });
    expect(m.answers[0]).toMatchObject({ state: 'failed', text: 'Half', kind: 'stalled' });
  });

  it('drops a cancelled card that has no words yet', () => {
    let m = apply(empty, start('a1'));
    m = apply(m, { type: 'failed', id: 'a1', message: 'x', kind: 'aborted' });
    expect(m.answers).toHaveLength(0);
  });

  it('carries the kind of a global problem and clears it on the next idle status', () => {
    let m = apply(empty, {
      type: 'status',
      state: 'unavailable',
      message: 'x',
      kind: 'no-keys',
    });
    expect(m.status).toMatchObject({ state: 'unavailable', kind: 'no-keys' });
    m = apply(m, { type: 'status', state: 'idle' });
    expect(m.status?.state).toBe('idle');
    expect(m.status?.kind).toBeUndefined();
  });
});
