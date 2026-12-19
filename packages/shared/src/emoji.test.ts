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
