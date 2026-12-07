import { describe, expect, it } from 'vitest';
import { buildTimeline } from './timeline';

const lines = [{ id: 1 }, { id: 2 }, { id: 3 }];
const keys = (items: ReturnType<typeof buildTimeline>) => items.map((i) => i.key);

describe('buildTimeline', () => {
  it('returns only lines when there are no answers', () => {
    expect(keys(buildTimeline(lines, []))).toEqual(['l1', 'l2', 'l3']);
  });
  it('puts an answer right after the line it followed', () => {
    const out = buildTimeline(lines, [{ id: 'x', afterLineId: 2 }]);
    expect(keys(out)).toEqual(['l1', 'l2', 'ax', 'l3']);
  });
  it('keeps answers after the same line in their own order', () => {
    const out = buildTimeline(lines, [
      { id: 'x', afterLineId: 1 },
      { id: 'y', afterLineId: 1 },
      { id: 'z', afterLineId: 3 },
    ]);
    expect(keys(out)).toEqual(['l1', 'ax', 'ay', 'l2', 'l3', 'az']);
  });
  it('puts answers with no line, or a dropped line, at the top', () => {
    const out = buildTimeline(lines, [
      { id: 'x', afterLineId: null },
      { id: 'y', afterLineId: 99 },
    ]);
    expect(keys(out)).toEqual(['ax', 'ay', 'l1', 'l2', 'l3']);
  });
});
