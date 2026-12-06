import { describe, expect, it } from 'vitest';
import { classifyCloudError, classifyTokenStatus } from './cloud-errors';

describe('classifyCloudError', () => {
  it.each([
    ['Unauthorized Connection: Insufficient funds', 1008, 'exhausted'],
    ['Unauthorized Connection: Invalid API key', 1008, 'invalid'],
    ['Unauthorized Connection: API key is disabled', 1008, 'invalid'],
    ['Unauthorized Connection: No metronome account found', 1008, 'invalid'],
    ['Unauthorized Connection: Too many concurrent sessions', 1008, 'rate'],
    ['Unauthorized Connection: Signature has expired', 1008, 'token'],
    ['something new', 1008, 'invalid'], // unknown 1008 never causes a reconnect loop
    ['', 3008, 'other'],
    ['', 1006, 'other'],
  ] as const)('%s (%s) is %s', (text, code, expected) => {
    expect(classifyCloudError(text, code)).toBe(expected);
  });

  it('tells the rate limit from an exhausted key by the text, not the code', () => {
    expect(classifyCloudError('Too many concurrent sessions', 1008)).not.toBe('exhausted');
  });
});

describe('classifyTokenStatus', () => {
  it('maps statuses and body text to a verdict', () => {
    expect(classifyTokenStatus(401)).toBe('invalid');
    expect(classifyTokenStatus(403)).toBe('invalid');
    expect(classifyTokenStatus(402)).toBe('exhausted');
    expect(classifyTokenStatus(429)).toBe('rate');
    expect(classifyTokenStatus(500)).toBe('other');
    expect(classifyTokenStatus(400, 'Insufficient funds')).toBe('exhausted');
  });
});
