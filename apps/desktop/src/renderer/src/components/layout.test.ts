import { describe, expect, it } from 'vitest';
import { fitBox, VIDEO_RATIO } from './layout';

describe('fitBox', () => {
  it('limits a wide cell by its height and keeps 16:9', () => {
    expect(fitBox(900, 300)).toEqual({ width: 533, height: 299 });
  });
  it('limits a tall, narrow cell by its width instead of stretching tall', () => {
    const fit = fitBox(200, 600);
    expect(fit).toEqual({ width: 200, height: 112 });
    expect(Math.abs(fit.width / fit.height - VIDEO_RATIO)).toBeLessThan(0.05);
  });
  it('returns nothing for an empty cell', () => {
    expect(fitBox(0, 100)).toEqual({ width: 0, height: 0 });
  });
});
