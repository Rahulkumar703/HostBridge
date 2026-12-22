import { describe, expect, it } from 'vitest';
import { ANSWER_CONTEXT_LIMITS, DEFAULT_ANSWER_INSTRUCTIONS, answerContextSchema } from './answers';

describe('DEFAULT_ANSWER_INSTRUCTIONS', () => {
  it('is non-empty, plain text and under the instructions limit', () => {
    expect(DEFAULT_ANSWER_INSTRUCTIONS.length).toBeGreaterThan(2500);
    expect(DEFAULT_ANSWER_INSTRUCTIONS.length).toBeLessThan(6000);
    expect(DEFAULT_ANSWER_INSTRUCTIONS.length).toBeLessThanOrEqual(
      ANSWER_CONTEXT_LIMITS.instructions,
    );
    expect(DEFAULT_ANSWER_INSTRUCTIONS).not.toMatch(/^\|/m);
  });
  it('states the exact-introduction rule', () => {
    expect(DEFAULT_ANSWER_INSTRUCTIONS).toMatch(/exactly, word for word/);
  });
});

describe('answer context limits', () => {
  it('accepts the new sizes and rejects bigger ones', () => {
    const at = (f: keyof typeof ANSWER_CONTEXT_LIMITS, n: number) => ({
      introduction: '',
      resume: '',
      project: '',
      instructions: '',
      [f]: 'x'.repeat(n),
    });
    expect(ANSWER_CONTEXT_LIMITS).toEqual({
      introduction: 4000,
      resume: 20000,
      project: 20000,
      instructions: 16000,
    });
    for (const f of Object.keys(ANSWER_CONTEXT_LIMITS) as (keyof typeof ANSWER_CONTEXT_LIMITS)[]) {
      expect(answerContextSchema.safeParse(at(f, ANSWER_CONTEXT_LIMITS[f])).success).toBe(true);
      expect(answerContextSchema.safeParse(at(f, ANSWER_CONTEXT_LIMITS[f] + 1)).success).toBe(
        false,
      );
    }
  });
});
