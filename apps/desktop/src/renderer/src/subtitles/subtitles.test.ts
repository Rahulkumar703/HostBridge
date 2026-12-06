import { describe, expect, it } from 'vitest';
import {
  applyText,
  pickColor,
  EMPTY_TEXT,
  linesToText,
  MAX_LINES,
  type TextState,
} from './subtitleText';
import { prioritize, selectStreams } from './streamSelection';

const ev = (sourceId: string, seq: number, text: string, final = false) => ({
  sourceId,
  seq,
  text,
  final,
});

function run(events: ReturnType<typeof ev>[]): TextState {
  return events.reduce(applyText, EMPTY_TEXT);
}

describe('text assembly', () => {
  it('edits the open line with partials and closes it on final', () => {
    const state = run([
      ev('mic:a', 1, 'hel'),
      ev('mic:a', 2, 'hello wor'),
      ev('mic:a', 3, 'Hello world.', true),
    ]);
    expect(state.lines).toHaveLength(1);
    expect(state.lines[0]).toMatchObject({ text: 'Hello world.', final: true });
  });

  it('starts a new line after a final and keeps sources apart', () => {
    const state = run([
      ev('mic:a', 1, 'one', true),
      ev('mic:b', 1, 'two'),
      ev('mic:a', 2, 'three'),
    ]);
    expect(state.lines.map((l) => l.text)).toEqual(['one', 'two', 'three']);
  });

  it('replaces a final line in place when a correction arrives', () => {
    const before = run([ev('mic:a', 1, 'hello world', true), ev('mic:a', 2, 'next')]);
    const id = before.lines[0]?.id;
    const after = applyText(before, { ...ev('mic:a', 1, 'Hello, world.', true), replaces: true });
    expect(after.lines.map((l) => l.text)).toEqual(['Hello, world.', 'next']);
    expect(after.lines[0]?.id).toBe(id);
    expect(after.lines[1]?.final).toBe(false);
    const unknown = applyText(after, { ...ev('mic:a', 9, 'x', true), replaces: true });
    expect(unknown).toBe(after);
  });

  it('ignores a late partial and drops an empty final', () => {
    const late = run([ev('mic:a', 5, 'new'), ev('mic:a', 4, 'old')]);
    expect(late.lines[0]?.text).toBe('new');
    expect(run([ev('mic:a', 1, 'x'), ev('mic:a', 2, '', true)]).lines).toHaveLength(0);
  });

  it('keeps only the last lines', () => {
    const total = MAX_LINES + 10;
    const state = run(Array.from({ length: total }, (_, i) => ev('mic:a', i, `line ${i}`, true)));
    expect(MAX_LINES).toBe(100);
    expect(state.lines).toHaveLength(MAX_LINES);
    expect(state.lines.at(-1)?.text).toBe(`line ${total - 1}`);
  });

  it('keeps one line (same id) from first partial to final', () => {
    const partial = run([ev('mic:a', 1, 'hel')]);
    const done = applyText(partial, ev('mic:a', 2, 'Hello.', true));
    expect(done.lines).toHaveLength(1);
    expect(done.lines[0]?.id).toBe(partial.lines[0]?.id);
  });

  it('copies plain text with names from the caller', () => {
    const state = run([ev('mic:a', 1, '<b>hi</b>', true), ev('share:a', 1, 'boom', true)]);
    const names: Record<string, string> = { 'mic:a': 'Ann', 'share:a': 'Ann (screen sound)' };
    expect(linesToText(state.lines, (id) => names[id] ?? 'Guest')).toBe(
      'Ann: <b>hi</b>\nAnn (screen sound): boom',
    );
  });
});

describe('stream selection', () => {
  const candidates = [
    { sourceId: 'mic:a', kind: 'mic' as const, rank: 1 },
    { sourceId: 'mic:b', kind: 'mic' as const, rank: 0 },
    { sourceId: 'share:c', kind: 'share' as const, rank: Infinity },
    { sourceId: 'mic:d', kind: 'mic' as const, rank: Infinity },
  ];

  it('puts shared sound first, then the loudest voices, and honours the switches', () => {
    expect(prioritize(candidates, { shareSound: true, voices: true })).toEqual([
      'share:c',
      'mic:b',
      'mic:a',
      'mic:d',
    ]);
    expect(prioritize(candidates, { shareSound: false, voices: true })[0]).toBe('mic:b');
    expect(prioritize(candidates, { shareSound: true, voices: false })).toEqual(['share:c']);
  });

  it('caps at three and switches only when the running stream is idle', () => {
    const wanted = ['share:c', 'mic:b', 'mic:a', 'mic:d'];
    const first = selectStreams([], wanted, () => true);
    expect(first).toEqual(['share:c', 'mic:b', 'mic:a']);
    const reordered = ['mic:d', 'share:c', 'mic:b', 'mic:a'];
    expect(selectStreams(first, reordered, () => false)).toEqual(first);
    expect(selectStreams(first, reordered, (id) => id === 'mic:a')).toEqual([
      'share:c',
      'mic:b',
      'mic:d',
    ]);
  });

  it('drops sources that are gone', () => {
    expect(selectStreams(['mic:a', 'mic:b'], ['mic:b'], () => false)).toEqual(['mic:b']);
  });
});

describe('pickColor', () => {
  it('cycles by id and never repeats the previous colour', () => {
    expect(pickColor(3, undefined)).toBe(3);
    expect(pickColor(8, 7)).toBe(0);
    expect(pickColor(11, 3)).toBe(4);
  });
});
