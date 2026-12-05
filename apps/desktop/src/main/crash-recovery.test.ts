import { describe, expect, it, vi } from 'vitest';
import { createCrashRecovery } from './crash-recovery';

function setup() {
  let time = 0;
  const reload = vi.fn();
  const giveUp = vi.fn();
  const scheduled: { fn: () => void; ms: number }[] = [];
  const recovery = createCrashRecovery({
    reload,
    giveUp,
    log: vi.fn(),
    now: () => time,
    schedule: (fn, ms) => scheduled.push({ fn, ms }),
  });
  return {
    recovery,
    reload,
    giveUp,
    scheduled,
    advance: (ms: number) => void (time += ms),
  };
}

describe('crash recovery', () => {
  it('reloads once after a short delay when the page process crashed', () => {
    const { recovery, reload, scheduled } = setup();
    recovery.onGone('crashed');
    expect(reload).not.toHaveBeenCalled();
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]?.ms).toBeGreaterThan(0);
    scheduled[0]?.fn();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each(['clean-exit', 'killed'])('ignores a %s', (reason) => {
    const { recovery, scheduled, giveUp } = setup();
    recovery.onGone(reason);
    expect(scheduled).toHaveLength(0);
    expect(giveUp).not.toHaveBeenCalled();
  });

  it('gives up after 3 reloads in a minute, once', () => {
    const { recovery, scheduled, giveUp } = setup();
    for (let i = 0; i < 3; i++) recovery.onGone('crashed');
    expect(scheduled).toHaveLength(3);
    recovery.onGone('oom');
    recovery.onGone('oom');
    expect(scheduled).toHaveLength(3);
    expect(giveUp).toHaveBeenCalledTimes(1);
  });

  it('forgets crashes older than a minute', () => {
    const { recovery, scheduled, giveUp, advance } = setup();
    for (let i = 0; i < 3; i++) recovery.onGone('crashed');
    advance(61_000);
    recovery.onGone('crashed');
    expect(scheduled).toHaveLength(4);
    expect(giveUp).not.toHaveBeenCalled();
  });
});
