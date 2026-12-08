import { describe, expect, it } from 'vitest';
import { fileStamp, formatHistory } from './format';

const e = { t: 0, kind: 'line', who: 'A', src: 'mic', text: 'hi' } as const;

describe('formatHistory', () => {
  it('has no meeting line for a whole room', () => {
    expect(formatHistory('ABCDEFGHJK', [e])).not.toContain('Meeting started');
  });

  it('adds a local meeting start line under the room line', () => {
    const t = new Date(2026, 11, 8, 20, 29, 5).getTime();
    const lines = formatHistory('ABCDEFGHJK', [e], t).split('\n');
    expect(lines[0]).toBe('HostBridge room ABCDEFGHJK');
    expect(lines[1]).toBe('Meeting started 2026-12-08 20:29');
    expect(fileStamp(t)).toBe('20261208-2029');
  });
});
