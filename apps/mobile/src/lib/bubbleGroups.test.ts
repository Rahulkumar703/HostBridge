import { describe, expect, it } from 'vitest';
import { groupPlaces } from './bubbleGroups';

const m = (id: string, senderId: string, createdAt = '2026-01-02T10:00:00') => ({
  id,
  senderId,
  createdAt,
});

describe('groupPlaces', () => {
  it('marks a single message as first and last', () => {
    expect(groupPlaces([m('a', 'x')]).get('a')).toEqual({ first: true, last: true });
  });

  it('groups consecutive messages of one sender (newest first)', () => {
    const p = groupPlaces([m('3', 'x'), m('2', 'x'), m('1', 'x')]);
    expect(p.get('3')).toEqual({ first: false, last: true });
    expect(p.get('2')).toEqual({ first: false, last: false });
    expect(p.get('1')).toEqual({ first: true, last: false });
  });

  it('splits groups when the sender changes', () => {
    const p = groupPlaces([m('3', 'x'), m('2', 'y'), m('1', 'y')]);
    expect(p.get('3')).toEqual({ first: true, last: true });
    expect(p.get('2')).toEqual({ first: false, last: true });
    expect(p.get('1')).toEqual({ first: true, last: false });
  });

  it('splits groups across days', () => {
    const p = groupPlaces([m('2', 'x', '2026-01-03T09:00:00'), m('1', 'x', '2026-01-02T23:00:00')]);
    expect(p.get('2')).toEqual({ first: true, last: true });
    expect(p.get('1')).toEqual({ first: true, last: true });
  });
});
