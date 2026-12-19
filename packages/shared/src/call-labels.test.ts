import { describe, expect, it } from 'vitest';
import { callTitle } from './call-labels';

describe('callTitle', () => {
  it('names ringing calls', () => {
    expect(callTitle('voice', 'ringing')).toBe('Voice call');
    expect(callTitle('video', 'ringing')).toBe('Video call');
    expect(callTitle(null, 'ringing')).toBe('Voice call');
  });
  it('names missed calls', () => {
    expect(callTitle('voice', 'missed')).toBe('Missed call');
    expect(callTitle('video', 'missed')).toBe('Missed video call');
  });
});
