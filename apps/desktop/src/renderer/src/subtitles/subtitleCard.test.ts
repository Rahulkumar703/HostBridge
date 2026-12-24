import { describe, expect, it } from 'vitest';
import { SUBTITLE_LINES_MAX, SUBTITLE_TOTAL_CHARS_MAX } from '@hostbridge/shared';
import {
  buildCard,
  cardCopyText,
  formatOffset,
  linesFromHistory,
  type CardSourceLine,
} from './subtitleCard';

const line = (i: number, text = `line ${i}`): CardSourceLine => ({
  speaker: 'Ann',
  source: 'microphone',
  text,
  at: 1_000_000 + i * 1000,
});

describe('buildCard', () => {
  it('keeps all lines when they fit and sets offsets from the first line', () => {
    const built = buildCard([line(0), line(1), line(5)]);
    expect(built?.trimmed).toBe(false);
    expect(built?.card.lines.map((l) => l.atMs)).toEqual([0, 1000, 5000]);
    expect(built?.card.startedAt).toBe(new Date(1_000_000).toISOString());
  });

  it('sends the latest lines when there are more than the line limit', () => {
    const lines = Array.from({ length: SUBTITLE_LINES_MAX + 5 }, (_, i) => line(i));
    const built = buildCard(lines);
    expect(built?.card.lines).toHaveLength(SUBTITLE_LINES_MAX);
    expect(built?.card.lines.at(-1)?.text).toBe(`line ${SUBTITLE_LINES_MAX + 4}`);
    expect(built?.trimmed).toBe(true);
  });

  it('respects the total character limit, dropping the oldest lines', () => {
    const lines = Array.from({ length: 30 }, (_, i) => line(i, 'x'.repeat(400)));
    const built = buildCard(lines);
    const total = built?.card.lines.reduce((n, l) => n + l.text.length + l.speaker.length, 0) ?? 0;
    expect(total).toBeLessThanOrEqual(SUBTITLE_TOTAL_CHARS_MAX);
    expect(built?.trimmed).toBe(true);
  });

  it('splits a text longer than one card line instead of cutting it', () => {
    const text = `${'word '.repeat(1000)}end`;
    const built = buildCard([line(0, text)]);
    expect(built?.card.lines.length).toBeGreaterThan(1);
    expect(built?.card.lines.map((l) => l.text).join(' ')).toBe(text);
  });

  it('keeps one answer as one line with its line breaks (tables need them)', () => {
    const md =
      'Hooks:\n\n| Hook | Use |\n|---|---|\n| ngOnInit | Fetch |\n\nIn our project we used it.'.repeat(
        8,
      );
    const built = buildCard([{ ...line(0, md), speaker: 'Answer', source: null }]);
    expect(built?.card.lines).toHaveLength(1);
    expect(built?.card.lines[0]?.text).toContain('| Hook | Use |\n|---|---|');
  });

  it('returns null for nothing', () => {
    expect(buildCard([])).toBeNull();
    expect(buildCard([line(0, '   ')])).toBeNull();
  });
});

describe('helpers', () => {
  it('formats offsets', () => {
    expect(formatOffset(32_000)).toBe('0:32');
    expect(formatOffset(3_789_000)).toBe('1:03:09');
  });

  it('copies only what the clipboard bridge accepts, newest first kept', () => {
    const built = buildCard(Array.from({ length: 20 }, (_, i) => line(i, 'y'.repeat(300))));
    const { text, count } = cardCopyText(built!.card);
    expect(text.length).toBeLessThanOrEqual(4000);
    expect(count).toBeLessThan(built!.card.lines.length);
  });
});

describe('linesFromHistory questions', () => {
  const ans = {
    t: 5000,
    kind: 'answer',
    who: 'Answer',
    src: 'mic',
    text: 'A.',
    q: 'Why?',
  } as const;

  it('adds the question before an answer when no saved line holds it', () => {
    expect(linesFromHistory([ans], true).map((l) => `${l.speaker}: ${l.text}`)).toEqual([
      'Question: Why?',
      'Answer: A.',
    ]);
    expect(cardCopyText(buildCard(linesFromHistory([ans], true))!.card).text).toBe(
      'Question: Why?\nAnswer: A.',
    );
  });

  it('only looks at lines since the previous answer', () => {
    const lines = linesFromHistory(
      [{ t: 1, kind: 'line', who: 'Ann', src: 'mic', text: 'Why?' }, { ...ans, t: 2 }, ans],
      true,
    );
    expect(lines.map((l) => l.speaker)).toEqual(['Ann', 'Answer', 'Question', 'Answer']);
  });

  it('keeps a question you said when the answers are left out', () => {
    expect(linesFromHistory([ans], false).map((l) => `${l.speaker}: ${l.text}`)).toEqual([
      'Question: Why?',
    ]);
    const spoken = [{ t: 1, kind: 'line', who: 'Ann', src: 'mic', text: 'Why?' } as const, ans];
    expect(linesFromHistory(spoken, false).map((l) => `${l.speaker}: ${l.text}`)).toEqual([
      'Ann: Why?',
    ]);
  });
});
