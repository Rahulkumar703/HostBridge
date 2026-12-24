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
  it('sends Q and A pairs when the meeting has answers', () => {
    const out = buildChatMessages([line(1, 'hi'), answer(2, 'What is DNS?', 'A phone book.')]);
    expect(out.messages).toEqual(['Q: What is DNS? A: A phone book.']);
    expect(out.sent).toBe(1);
  });

  it('sends the lines when there are no answers', () => {
    expect(buildChatMessages([line(1, 'hi'), line(2, 'there')]).messages).toEqual([
      'Ann: hi | Ann: there',
    ]);
  });

  it('stops at four messages of at most 500 characters', () => {
    const entries = Array.from({ length: 30 }, (_, i) => line(i, 'word '.repeat(60)));
    const out = buildChatMessages(entries);
    expect(out.messages.length).toBeLessThanOrEqual(4);
    expect(out.messages.every((m) => m.length <= 500)).toBe(true);
    expect(out.sent).toBeLessThan(out.total);
  });
});

describe('buildChatMessages without answers', () => {
  it('keeps a question that was only saved inside an answer (your own voice)', () => {
    const own: HistoryEntry[] = [
      { t: 1, kind: 'answer', who: 'Answer', src: 'mic', text: 'Because.', q: 'Why?' },
    ];
    expect(buildChatMessages(own, { includeAnswers: false }).messages).toEqual(['Question: Why?']);
  });
});
