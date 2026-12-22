import { describe, expect, it } from 'vitest';
import {
  ANSWER_CONTEXT_LIMITS,
  DEFAULT_ANSWER_INSTRUCTIONS,
  EMPTY_ANSWER_CONTEXT,
} from '@hostbridge/shared';
import {
  buildPrompt,
  HISTORY_MAX_CHARS,
  HISTORY_MAX_PAIRS,
  QUESTION_MAX_CHARS,
  selectHistory,
  TRIM_MARKER,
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

  it('asks for spoken first-person Markdown answers and repair of misheard words', () => {
    const { system } = buildPrompt({ context, history: [], question: 'Q?' });
    expect(system).toContain('live speech-to-text');
    expect(system).toContain('silently repair');
    expect(system).toContain('30 to 40 seconds');
    expect(system).not.toContain('no markdown');
    expect(system).toContain('never address a listener');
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

  it('enforces the character cap of each field before trimming', () => {
    const big = 'Z'.repeat(30_000);
    const { system } = buildPrompt({
      context: { introduction: big, resume: '', project: '', instructions: big },
      history: [],
      question: 'Q?',
    });
    const xs = system.match(/Z/g)?.length ?? 0;
    expect(xs).toBe(ANSWER_CONTEXT_LIMITS.introduction + ANSWER_CONTEXT_LIMITS.instructions);
  });

  it('uses the default instructions when the stored ones are empty', () => {
    const { system } = buildPrompt({
      context: { ...context, instructions: '' },
      history: [],
      question: 'Q?',
    });
    expect(system).toContain(DEFAULT_ANSWER_INSTRUCTIONS);
  });

  it('replaces the default with a stored value exactly', () => {
    const { system } = buildPrompt({ context, history: [], question: 'Q?' });
    expect(system).toContain('## Behavior instructions\nCUSTOM-TEXT\n\n## Introduction');
    expect(system).not.toContain(DEFAULT_ANSWER_INSTRUCTIONS);
  });

  it('always carries the fixed introduction rule, with or without an introduction', () => {
    for (const introduction of ['INTRO-TEXT', '']) {
      const { system } = buildPrompt({
        context: { ...context, introduction },
        history: [],
        question: 'Q?',
      });
      expect(system).toContain('Introduction rule:');
      expect(system).toContain('has not been set up yet');
    }
    const none = buildPrompt({ context: EMPTY_ANSWER_CONTEXT, history: [], question: 'Q?' });
    expect(none.system).not.toContain('## Introduction');
  });

  it('trims the longer of resume and project to the budget and keeps the introduction whole', () => {
    const intro = 'I'.repeat(ANSWER_CONTEXT_LIMITS.introduction);
    const prompt = buildPrompt({
      context: {
        introduction: intro,
        resume: 'r'.repeat(20_000),
        project: 'p'.repeat(5_000),
        instructions: '',
      },
      history: [],
      question: 'Q?',
    });
    expect(prompt.system).toContain(intro);
    expect(prompt.system).toContain(TRIM_MARKER);
    const body = (prompt.system.match(/[rp]/g) ?? []).length;
    expect(prompt.trimmed).toEqual({
      resume: { from: 20_000, to: expect.any(Number) as number },
      project: { from: 5_000, to: expect.any(Number) as number },
    });
    expect(prompt.trimmed?.resume.to).toBeGreaterThan(prompt.trimmed?.project.to ?? 0);
    expect(body).toBeGreaterThan(0);
  });

  it('does not trim within the budget', () => {
    const prompt = buildPrompt({ context, history: [], question: 'Q?' });
    expect(prompt.trimmed).toBeUndefined();
    expect(prompt.system).not.toContain(TRIM_MARKER);
  });

  it('skips empty sections', () => {
    const { system } = buildPrompt({ context: EMPTY_ANSWER_CONTEXT, history: [], question: 'Q?' });
    expect(system).not.toContain('## Introduction');
    expect(system).not.toContain('## Resume');
    expect(system).not.toContain('## Project');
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
