import { describe, expect, it } from 'vitest';
import {
  canPinMore,
  dropGone,
  fitBox,
  MAX_PINNED,
  stageColumns,
  togglePin,
  VIDEO_RATIO,
} from './layout';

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

describe('pinning', () => {
  it('pins and unpins, keeping order', () => {
    expect(togglePin(['a'], 'b')).toEqual(['a', 'b']);
    expect(togglePin(['a', 'b'], 'a')).toEqual(['b']);
  });
  it('refuses a pin beyond the maximum of 4, but still allows unpinning', () => {
    const full = ['a', 'b', 'c', 'd'];
    expect(MAX_PINNED).toBe(4);
    expect(togglePin(full, 'e')).toBe(full);
    expect(togglePin(full, 'd')).toEqual(['a', 'b', 'c']);
  });
  it('counts room in the main area', () => {
    expect(canPinMore(3)).toBe(true);
    expect(canPinMore(4)).toBe(false);
  });
  it('drops people who left and keeps the same array when nobody did', () => {
    const pins = ['a', 'b'];
    expect(dropGone(pins, [{ id: 'a' }, { id: 'b' }])).toBe(pins);
    expect(dropGone(pins, [{ id: 'b' }])).toEqual(['b']);
  });
  it('shares the main area equally: 1 full, 2 halves, 3-4 grid', () => {
    expect(stageColumns(1)).toBe('grid-cols-1');
    expect(stageColumns(2)).toBe('grid-cols-2');
    expect(stageColumns(3)).toBe('grid-cols-2');
    expect(stageColumns(4)).toBe('grid-cols-2');
  });
});
