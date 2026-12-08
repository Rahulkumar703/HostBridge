import { describe, expect, it } from 'vitest';
import { ANSWER_CONTEXT_LIMITS, EMPTY_ANSWER_CONTEXT } from '@hostbridge/shared';
import {
  buildPrompt,
  HISTORY_MAX_CHARS,
  HISTORY_MAX_PAIRS,
  QUESTION_MAX_CHARS,
  selectHistory,
  type HistoryItem,
} from './prompt';

const context = {
  introduction: 'INTRO-TEXT',
  resume: 'RESUME-TEXT',
  project: 'PROJECT-TEXT',
  instructions: 'CUSTOM-TEXT',
};

describe('buildPrompt', () => {
  it('orders system rules, instructions, introduction, resume, project', () => {
    const { system } = buildPrompt({ context, history: [], question: 'Q?' });
    const at = (s: string): number => system.indexOf(s);
    expect(at('You help the user')).toBe(0);
    expect(at('CUSTOM-TEXT')).toBeGreaterThan(0);
    expect(at('INTRO-TEXT')).toBeGreaterThan(at('CUSTOM-TEXT'));
    expect(at('RESUME-TEXT')).toBeGreaterThan(at('INTRO-TEXT'));
    expect(at('PROJECT-TEXT')).toBeGreaterThan(at('RESUME-TEXT'));
  });

  it('puts history before the question and the question last', () => {
    const { turns } = buildPrompt({
      context,
      history: [{ question: 'old q', answer: 'old a' }],
      question: 'new q',
    });
    expect(turns).toEqual([
      { role: 'user', text: 'old q' },
      { role: 'assistant', text: 'old a' },
      { role: 'user', text: 'new q' },
    ]);
  });

  it('enforces the character caps per field', () => {
    const big = 'x'.repeat(20_000);
    const { system } = buildPrompt({
      context: { introduction: big, resume: big, project: big, instructions: big },
      history: [],
      question: 'Q?',
    });
    const total = Object.values(ANSWER_CONTEXT_LIMITS).reduce((a, b) => a + b, 0);
    const xs = system.match(/x/g)?.length ?? 0;
    expect(xs).toBe(total);
  });

  it('skips empty sections', () => {
    const { system } = buildPrompt({ context: EMPTY_ANSWER_CONTEXT, history: [], question: 'Q?' });
    expect(system).not.toContain('## ');
  });

  it('keeps the end of a very long question', () => {
    const { turns } = buildPrompt({
      context,
      history: [],
      question: `${'a'.repeat(QUESTION_MAX_CHARS)}END`,
    });
    const last = turns[turns.length - 1];
    expect(last?.text.length).toBe(QUESTION_MAX_CHARS);
    expect(last?.text.endsWith('END')).toBe(true);
  });
});

describe('selectHistory', () => {
  const item = (n: number, size = 10): HistoryItem => ({
    question: `q${String(n)}`.padEnd(size, '.'),
    answer: 'a'.repeat(size),
  });

  it('keeps the last 4 pairs, oldest first', () => {
    const all = Array.from({ length: 10 }, (_, i) => item(i));
    const picked = selectHistory(all);
    expect(picked).toHaveLength(HISTORY_MAX_PAIRS);
    expect(picked[0]?.question.startsWith('q6')).toBe(true);
    expect(picked[3]?.question.startsWith('q9')).toBe(true);
  });

  it('stops at about 4000 characters, whichever limit is smaller', () => {
    const all = Array.from({ length: 6 }, (_, i) => item(i, 600)); // 1200 chars per pair
    const picked = selectHistory(all);
    expect(picked).toHaveLength(3);
    const chars = picked.reduce((n, p) => n + p.question.length + p.answer.length, 0);
    expect(chars).toBeLessThanOrEqual(HISTORY_MAX_CHARS);
  });
});
