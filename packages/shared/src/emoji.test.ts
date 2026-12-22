import { describe, expect, it } from 'vitest';
import { EMOJI, EMOJI_CATEGORIES, searchEmoji } from './emoji';

describe('emoji data', () => {
  it('starts with the desktop set', () => {
    expect(EMOJI_CATEGORIES[0]?.emoji).toBe(EMOJI);
    expect(EMOJI).toHaveLength(28);
  });

  it('has no empty category and no unnamed emoji', () => {
    for (const c of EMOJI_CATEGORIES) {
      expect(c.emoji.length).toBeGreaterThan(0);
      for (const [e, name] of c.emoji) expect(e && name).toBeTruthy();
    }
  });

  it('searches by every word of the name', () => {
    expect(searchEmoji('thumbs up').map((e) => e[0])).toEqual(['👍']);
    expect(searchEmoji('HEART').length).toBeGreaterThan(3);
    expect(searchEmoji('  ')).toEqual([]);
    expect(searchEmoji('zzzz')).toEqual([]);
  });
});

import { emojiOnlyCount, emojiOnlyScale } from './emoji';

describe('emoji only', () => {
  it('counts messages made only of emoji', () => {
    expect(emojiOnlyCount('😀')).toBe(1);
    expect(emojiOnlyCount('😀 😂')).toBe(2);
    expect(emojiOnlyCount('😍😍😍')).toBe(3);
  });
  it('is 0 when there is any text', () => {
    expect(emojiOnlyCount('hi 😀')).toBe(0);
    expect(emojiOnlyCount('😀!')).toBe(0);
    expect(emojiOnlyCount('')).toBe(0);
    expect(emojiOnlyCount('   ')).toBe(0);
  });
  it('scales down as the count grows', () => {
    expect(emojiOnlyScale(0)).toBe(1);
    expect(emojiOnlyScale(1)).toBeGreaterThan(emojiOnlyScale(3));
    expect(emojiOnlyScale(3)).toBeGreaterThan(emojiOnlyScale(6));
  });
});
