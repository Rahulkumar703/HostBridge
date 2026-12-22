import { describe, expect, it } from 'vitest';
import { groupUnits, pickUnit, planScroll } from './questionUnits';
import { buildTimeline } from './timeline';

describe('groupUnits', () => {
  it('joins a line with its answers and leaves other lines alone', () => {
    const items = buildTimeline(
      [{ id: 1 }, { id: 2 }, { id: 3 }],
      [
        { id: 'a', afterLineId: 2 },
        { id: 'b', afterLineId: 2 },
        { id: 'c', afterLineId: null },
      ],
    );
    const out = groupUnits(items);
    expect(out.map((s) => [s.key, s.unit, s.items.length])).toEqual([
      ['ac', true, 1],
      ['l1', false, 1],
      ['l2', true, 3],
      ['l3', false, 1],
    ]);
  });
});

describe('pickUnit', () => {
  const tops = [0, 100, 300];
  it('goes to the next unit, or null after the last', () => {
    expect(pickUnit(tops, 0, 'next')).toBe(100);
    expect(pickUnit(tops, 150, 'next')).toBe(300);
    expect(pickUnit(tops, 300, 'next')).toBeNull();
  });
  it('goes back to the start of the unit being read, then the one before', () => {
    expect(pickUnit(tops, 150, 'previous')).toBe(100);
    expect(pickUnit(tops, 100, 'previous')).toBe(0);
    expect(pickUnit(tops, 0, 'previous')).toBe(0);
  });
});

describe('planScroll', () => {
  const base = {
    newestUnit: 'q2',
    previousNewest: 'q1',
    pinned: 'q1',
    pinScrolled: 'q1',
    stick: true,
    scrollToLatest: false,
    pinnedInList: true,
  };
  it('pins a new question when following and scrolls to its top once', () => {
    expect(planScroll(base)).toEqual({ pin: 'q2', scroll: 'unit' });
  });
  it('does not follow the bottom while the pinned answer grows', () => {
    const grown = {
      ...base,
      newestUnit: 'q2',
      previousNewest: 'q2',
      pinned: 'q2',
      pinScrolled: 'q2',
    };
    expect(planScroll(grown)).toEqual({ pin: 'q2', scroll: 'none' });
    expect(planScroll({ ...grown, scrollToLatest: true })).toEqual({ pin: 'q2', scroll: 'none' });
  });
  it('keeps the reader where they are when they scrolled away', () => {
    expect(planScroll({ ...base, stick: false })).toEqual({ pin: 'q1', scroll: 'none' });
  });
  it('follows the end for plain lines with no unit', () => {
    const plain = {
      ...base,
      newestUnit: null,
      previousNewest: null,
      pinned: null,
      pinScrolled: null,
    };
    expect(planScroll(plain).scroll).toBe('bottom');
    expect(planScroll({ ...plain, stick: false }).scroll).toBe('none');
  });
});
