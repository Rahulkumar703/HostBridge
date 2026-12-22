import { describe, expect, it } from 'vitest';
import { bigEmojiStyle } from './emojiMessage';

describe('bigEmojiStyle', () => {
  it('is null for text', () => {
    expect(bigEmojiStyle('hi 😀')).toBeNull();
    expect(bigEmojiStyle('')).toBeNull();
  });
  it('scales by count', () => {
    const one = bigEmojiStyle('😀')!;
    const three = bigEmojiStyle('😀😀😀')!;
    const many = bigEmojiStyle('😀😀😀😀😀')!;
    expect(one.fontSize).toBeGreaterThan(three.fontSize);
    expect(three.fontSize).toBeGreaterThan(many.fontSize);
    expect(many.fontSize).toBeGreaterThan(16);
    expect(one.lineHeight).toBeGreaterThan(one.fontSize);
  });
});
