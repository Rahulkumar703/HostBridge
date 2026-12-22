import { describe, expect, it } from 'vitest';
import { computeCallOutcome, fallbackAnsweredAt, roomClosedAt } from './call-outcome';

const t = (s: string) => new Date(`2026-12-19T${s}Z`);
const room = (over: Partial<Parameters<typeof computeCallOutcome>[0]> = {}) => ({
  id: 'r',
  answeredAt: null,
  callEndedAt: null,
  endedAt: null,
  expiresAt: t('23:00:00'),
  ...over,
});

describe('roomClosedAt', () => {
  it('is null while open, the earlier of ended and expired once closed', () => {
    expect(roomClosedAt(room(), t('10:00:00'))).toBeNull();
    expect(roomClosedAt(room(), t('23:30:00'))).toEqual(t('23:00:00'));
    expect(roomClosedAt(room({ endedAt: t('12:00:00') }), t('13:00:00'))).toEqual(t('12:00:00'));
    expect(roomClosedAt(room({ endedAt: t('23:30:00') }), t('23:40:00'))).toEqual(t('23:00:00'));
  });
});

describe('fallbackAnsweredAt', () => {
  it('needs two different identities connected at the same time', () => {
    const closed = t('12:00:00');
    const a = { identity: 'user:a', joinedAt: t('10:00:00'), leftAt: t('10:05:00') };
    const b = { identity: 'user:b', joinedAt: t('10:06:00'), leftAt: null };
    expect(fallbackAnsweredAt([a, b], closed)).toBeNull();
    const c = { ...b, joinedAt: t('10:03:00') };
    expect(fallbackAnsweredAt([a, c], closed)).toEqual(t('10:03:00'));
    // The same person twice is not two people.
    expect(fallbackAnsweredAt([a, { ...a, joinedAt: t('10:01:00') }], closed)).toBeNull();
  });
});

describe('computeCallOutcome', () => {
  it('is empty before an answer, ongoing after, ended with a duration', () => {
    expect(computeCallOutcome(room(), [], t('10:00:00'))).toEqual({
      answeredAt: null,
      endedAt: null,
      durationSeconds: null,
    });
    const ongoing = computeCallOutcome(room({ answeredAt: t('10:00:00') }), [], t('10:01:00'));
    expect(ongoing.endedAt).toBeNull();
    const ended = computeCallOutcome(
      room({ answeredAt: t('10:00:00'), callEndedAt: t('10:02:05') }),
      [],
      t('10:03:00'),
    );
    expect(ended.durationSeconds).toBe(125);
  });

  it('falls back to the last leave time, else the close time, when the end event was lost', () => {
    const answered = room({ answeredAt: t('10:00:00'), endedAt: t('11:00:00') });
    const left = [{ identity: 'user:a', joinedAt: t('10:00:00'), leftAt: t('10:30:00') }];
    expect(computeCallOutcome(answered, left, t('12:00:00')).durationSeconds).toBe(1800);
    expect(computeCallOutcome(answered, [], t('12:00:00')).durationSeconds).toBe(3600);
  });

  it('derives the answer from participants when that event was lost', () => {
    const closed = room({ endedAt: t('11:00:00') });
    const people = [
      { identity: 'user:a', joinedAt: t('10:00:00'), leftAt: t('10:10:00') },
      { identity: 'user:b', joinedAt: t('10:01:00'), leftAt: t('10:09:00') },
    ];
    const out = computeCallOutcome(closed, people, t('12:00:00'));
    expect(out.answeredAt).toBe(t('10:01:00').toISOString());
    expect(out.durationSeconds).toBe(9 * 60);
  });
});
