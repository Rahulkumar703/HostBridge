/** The one timer for every stats chip of the call UI (ADR-0031). */
export const STATS_INTERVAL_MS = 2000;

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

/**
 * Calls `listener` every 2 seconds while at least one chip is subscribed. Chips subscribe only
 * while their tile is shown, so a hidden window has no listeners and the timer is not running.
 */
export function subscribeStatsClock(listener: () => void): () => void {
  listeners.add(listener);
  timer ??= setInterval(() => {
    for (const each of [...listeners]) each();
  }, STATS_INTERVAL_MS);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** Test helper. */
export const statsClockRunning = (): boolean => timer !== null;
