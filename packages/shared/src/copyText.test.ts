import { describe, expect, it } from 'vitest';
import { copySubtitleTextSchema, copyTextSchema } from './ipc.js';

describe('copyTextSchema (room codes)', () => {
  it('accepts 64 characters and rejects 65', () => {
    expect(copyTextSchema.safeParse('a'.repeat(64)).success).toBe(true);
    expect(copyTextSchema.safeParse('a'.repeat(65)).success).toBe(false);
  });
});

describe('copySubtitleTextSchema', () => {
  it('accepts a 2000-character text with newlines', () => {
    expect(copySubtitleTextSchema.safeParse(`${'a'.repeat(1999)}\nb`).success).toBe(true);
  });
  it('accepts 4000 and rejects 4001 characters', () => {
    expect(copySubtitleTextSchema.safeParse('a'.repeat(4000)).success).toBe(true);
    expect(copySubtitleTextSchema.safeParse('a'.repeat(4001)).success).toBe(false);
  });
  it('rejects empty text and control characters other than newline', () => {
    expect(copySubtitleTextSchema.safeParse('').success).toBe(false);
    expect(copySubtitleTextSchema.safeParse('a\u0000b').success).toBe(false);
    expect(copySubtitleTextSchema.safeParse('a\tb').success).toBe(false);
  });
});
