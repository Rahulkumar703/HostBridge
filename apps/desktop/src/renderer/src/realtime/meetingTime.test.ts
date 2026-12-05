import { describe, expect, it } from 'vitest';
import { formatClockIST, formatElapsed } from './meetingTime';

describe('formatElapsed', () => {
  it('shows m:ss under an hour', () => {
    expect(formatElapsed(0)).toBe('0:00');
    expect(formatElapsed(5_999)).toBe('0:05');
    expect(formatElapsed(65_000)).toBe('1:05');
    expect(formatElapsed(59 * 60_000 + 59_000)).toBe('59:59');
  });
  it('shows h:mm:ss from one hour', () => {
    expect(formatElapsed(3_600_000)).toBe('1:00:00');
    expect(formatElapsed(3_600_000 * 2 + 5 * 60_000 + 7_000)).toBe('2:05:07');
  });
  it('treats negative and invalid values as zero', () => {
    expect(formatElapsed(-5_000)).toBe('0:00');
    expect(formatElapsed(Number.NaN)).toBe('0:00');
  });
});

describe('formatClockIST', () => {
  it('formats in India time with uppercase AM/PM and no seconds', () => {
    expect(formatClockIST(Date.UTC(2026, 11, 5, 6, 53, 59))).toBe('12:23 PM');
    expect(formatClockIST(Date.UTC(2026, 11, 5, 3, 7))).toBe('8:37 AM');
  });
  it('handles noon, midnight and a UTC time that crosses the date', () => {
    expect(formatClockIST(Date.UTC(2026, 11, 5, 6, 30))).toBe('12:00 PM');
    expect(formatClockIST(Date.UTC(2026, 11, 5, 18, 30))).toBe('12:00 AM');
    // 23:45 UTC on the 5th is 5:15 AM IST on the 6th.
    expect(formatClockIST(Date.UTC(2026, 11, 5, 23, 45))).toBe('5:15 AM');
  });
  it('gives an empty text for an invalid time', () => {
    expect(formatClockIST(Number.NaN)).toBe('');
  });
});
