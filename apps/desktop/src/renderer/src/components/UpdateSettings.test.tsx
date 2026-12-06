import { describe, expect, it } from 'vitest';
import { updateLabel } from './UpdateSettings';

describe('updateLabel', () => {
  it('says what is going on in plain words', () => {
    expect(updateLabel({ state: 'available', version: '0.4.0' }, '0.3.8')).toBe(
      'Version 0.4.0 is available.',
    );
    expect(updateLabel({ state: 'downloading', version: '0.4.0', percent: 41.6 }, '0.3.8')).toBe(
      'Downloading version 0.4.0… 42%',
    );
    expect(updateLabel({ state: 'up_to_date', checkedAt: 1 }, '0.3.8')).toContain('Up to date');
    expect(updateLabel({ state: 'error', message: 'No update.' }, '0.3.8')).toBe('No update.');
  });
});
