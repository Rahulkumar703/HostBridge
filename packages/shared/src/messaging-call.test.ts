import { describe, expect, it } from 'vitest';
import { callCardState, callCardSubtitle, formatCallDuration } from './messaging-call';

const t0 = Date.parse('2026-12-19T10:00:00Z');
const created = '2026-12-19T10:00:00Z';
describe('callCardState', () => {
  it('covers all states', () => {
    expect(callCardState({ createdAt: created }, t0 + 10_000)).toBe('ringing');
    expect(callCardState({ createdAt: created, call: null }, t0 + 61_000)).toBe('missed');
    const a = { answeredAt: created, endedAt: null, durationSeconds: null };
    expect(callCardState({ createdAt: created, call: a }, t0 + 999_000)).toBe('ongoing');
    expect(callCardState({ createdAt: created, call: { ...a, endedAt: created } }, t0)).toBe(
      'ended',
    );
  });
});
describe('formatCallDuration', () => {
  it('formats', () => {
    expect(formatCallDuration(0.4)).toBe('0 s');
    expect(formatCallDuration(45)).toBe('45 s');
    expect(formatCallDuration(725)).toBe('12 min 5 s');
    expect(formatCallDuration(3780)).toBe('1 h 3 min');
  });
});
describe('callCardSubtitle', () => {
  it('adds duration only when ended', () => {
    expect(callCardSubtitle('4:32 PM', 'ended', 725)).toBe('4:32 PM \u00b7 12 min 5 s');
    expect(callCardSubtitle('4:32 PM', 'missed', null)).toBe('4:32 PM');
    expect(callCardSubtitle('4:32 PM', 'ended', null)).toBe('4:32 PM');
  });
});
