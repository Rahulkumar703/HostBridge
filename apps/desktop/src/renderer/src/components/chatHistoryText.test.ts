import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from '@hostbridge/shared';
import { buildChatMessages } from './chatHistoryText';

const line = (t: number, text: string): HistoryEntry => ({
  t,
  kind: 'line',
  who: 'Ann',
  src: 'mic',
  text,
});
const answer = (t: number, q: string, text: string): HistoryEntry => ({
  t,
  kind: 'answer',
  who: 'AI',
  src: 'mic',
  text,
  q,
});

describe('buildChatMessages', () => {
  it('sends only what was said, never a saved answer', () => {
    const out = buildChatMessages([line(1, 'hi'), answer(2, 'hi', 'A phone book.')]);
    expect(out.messages).toEqual(['Ann: hi']);
    expect(out.sent).toBe(1);
  });

  it('joins the lines', () => {
    expect(buildChatMessages([line(1, 'hi'), line(2, 'there')]).messages).toEqual([
      'Ann: hi\nAnn: there',
    ]);
  });

  it('stops at four messages of at most 2000 characters', () => {
    const entries = Array.from({ length: 60 }, (_, i) => line(i, 'word '.repeat(60)));
    const out = buildChatMessages(entries);
    expect(out.messages.length).toBeLessThanOrEqual(4);
    expect(out.messages.every((m) => m.length <= 2000)).toBe(true);
    expect(out.sent).toBeLessThan(out.total);
  });
});

describe('buildChatMessages with old saved answers', () => {
  it('sends nothing of them, not even the question', () => {
    const own: HistoryEntry[] = [
      { t: 1, kind: 'answer', who: 'Answer', src: 'mic', text: 'Because.', q: 'Why?' },
    ];
    expect(buildChatMessages(own).messages).toEqual([]);
  });
});
