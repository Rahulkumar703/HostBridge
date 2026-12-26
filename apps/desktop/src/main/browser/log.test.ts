import { describe, expect, it, vi } from 'vitest';
import { createOnceLog } from './log';

describe('createOnceLog', () => {
  it('writes each event and kind once until reset', () => {
    const write = vi.fn();
    const { log, reset } = createOnceLog(write);
    for (let i = 0; i < 100; i += 1) {
      log('navigation-blocked', { kind: 'frame' });
      log('navigation-blocked', { kind: 'redirect' });
      log('permission-denied', { permission: 'media' });
    }
    expect(write).toHaveBeenCalledTimes(3);
    reset();
    log('navigation-blocked', { kind: 'frame' });
    expect(write).toHaveBeenCalledTimes(4);
  });
});
