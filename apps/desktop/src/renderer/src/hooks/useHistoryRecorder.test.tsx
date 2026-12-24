// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SubtitleLine } from '../subtitles/types';
import type { AnswerCard } from './useAnswers';
import { useHistoryRecorder } from './useHistoryRecorder';

const line = (id: number, sourceId: string, text: string, final = true): SubtitleLine => ({
  id,
  sourceId,
  text,
  final,
  color: 0,
});
const card = (id: string, state: AnswerCard['state'], text = 'Because.'): AnswerCard => ({
  id,
  afterLineId: null,
  question: 'Why?',
  provider: 'gemini',
  model: 'Flash',
  keyLabel: 'k',
  text,
  state,
});

type Props = {
  record: boolean;
  saveOwnVoice?: boolean;
  lines: SubtitleLine[];
  answers: AnswerCard[];
};

function setup(initial: Props) {
  const append = vi.fn(async () => undefined);
  const hook = renderHook(
    (props: Props) =>
      useHistoryRecorder({
        api: { append },
        code: 'ABCD-EFGH',
        nameOf: (id) => (id === 'mic:bob' ? 'Bob' : 'Guest'),
        isOwnVoice: (id) => id === 'mic:me',
        ...props,
      }),
    { initialProps: initial },
  );
  return { append, ...hook };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useHistoryRecorder', () => {
  it('starts no timer and sends nothing when idle or off', () => {
    const { append } = setup({ record: false, lines: [line(1, 'mic:bob', 'Hi.')], answers: [] });
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(append).not.toHaveBeenCalled();
    const on = setup({ record: true, lines: [], answers: [] });
    expect(vi.getTimerCount()).toBe(0);
    on.unmount();
  });

  it('sends finished lines of others 10 s after the first waiting entry', () => {
    const { append } = setup({
      record: true,
      lines: [
        line(1, 'mic:bob', 'Hello.'),
        line(2, 'mic:me', 'My own voice.'),
        line(3, 'share:bob', 'Movie.'),
        line(4, 'mic:bob', 'partial', false),
      ],
      answers: [],
    });
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(9_999);
    expect(append).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(append).toHaveBeenCalledTimes(1);
    const input = (append.mock.calls[0] as unknown[])[0] as {
      code: string;
      entries: Array<{ kind: string; who: string; src: string; text: string }>;
    };
    expect(input.code).toBe('ABCD-EFGH');
    expect(input.entries.map((e) => [e.who, e.src, e.text])).toEqual([
      ['Bob', 'mic', 'Hello.'],
      ['Guest', 'share', 'Movie.'],
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('saves your own voice lines when Subtitles for my voice is on', () => {
    const { append } = setup({
      record: true,
      saveOwnVoice: true,
      lines: [line(1, 'mic:me', 'What is DNS?'), line(2, 'mic:me', 'No answer for this.')],
      answers: [],
    });
    vi.advanceTimersByTime(10_000);
    const entries = (
      (append.mock.calls[0] as unknown[])[0] as { entries: Array<{ src: string; text: string }> }
    ).entries;
    expect(entries.map((e) => [e.src, e.text])).toEqual([
      ['mic', 'What is DNS?'],
      ['mic', 'No answer for this.'],
    ]);
  });

  it('sends at once when 20 entries wait', () => {
    const lines = Array.from({ length: 20 }, (_, i) => line(i + 1, 'mic:bob', `Line ${i}.`));
    const { append } = setup({ record: true, lines, answers: [] });
    expect(append).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('records completed answers only, and sends when recording stops', () => {
    const { append, rerender } = setup({
      record: true,
      lines: [],
      answers: [card('a', 'answering', 'Be'), card('b', 'failed', ''), card('c', 'done')],
    });
    expect(append).not.toHaveBeenCalled();
    rerender({ record: true, lines: [], answers: [card('a', 'done', 'Because.')] }); // c dismissed
    rerender({ record: false, lines: [], answers: [] });
    expect(append).toHaveBeenCalledTimes(1);
    const entries = ((append.mock.calls[0] as unknown[])[0] as { entries: unknown[] }).entries;
    expect(entries).toMatchObject([
      { kind: 'answer', q: 'Why?', model: 'Flash', text: 'Because.' },
      { kind: 'answer', text: 'Because.' },
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not save the same line twice', () => {
    const lines = [line(1, 'mic:bob', 'Hello.')];
    const { append, rerender } = setup({ record: true, lines, answers: [] });
    rerender({ record: true, lines: [...lines], answers: [] });
    vi.advanceTimersByTime(10_000);
    expect(append).toHaveBeenCalledTimes(1);
    const entries = ((append.mock.calls[0] as unknown[])[0] as { entries: unknown[] }).entries;
    expect(entries).toHaveLength(1);
  });
});
