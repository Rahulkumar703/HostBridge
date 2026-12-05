/** Why a renderer process ended (Electron's `render-process-gone` reasons). */
export type GoneReason = string;

export interface CrashRecoveryOptions {
  /** Loads the window's page again (the join screen; a call is lost after a crash). */
  reload(): void;
  /** Tells the person the app stopped working and offers a restart (loop guard tripped). */
  giveUp(): void;
  log(event: 'reload' | 'gave up', data: { reason: GoneReason; recent: number }): void;
  now?: () => number;
  schedule?: (fn: () => void, ms: number) => unknown;
  /** Wait before the reload so a crash that happens at once does not spin (ms). */
  delayMs?: number;
  /** Most reloads in `windowMs` before giving up. */
  max?: number;
  windowMs?: number;
}

/**
 * Brings the window back after the page process died: one automatic reload after a short delay.
 * If it keeps dying (more than `max` times a minute) it stops and asks the person to restart.
 * A clean exit, or a process we ended ourselves, is not a crash.
 */
export function createCrashRecovery(options: CrashRecoveryOptions): {
  onGone(reason: GoneReason): void;
} {
  const now = options.now ?? Date.now;
  const schedule = options.schedule ?? setTimeout;
  const delayMs = options.delayMs ?? 500;
  const max = options.max ?? 3;
  const windowMs = options.windowMs ?? 60_000;
  let reloads: number[] = [];
  let gaveUp = false;

  return {
    onGone(reason) {
      if (reason === 'clean-exit' || reason === 'killed' || gaveUp) return;
      const t = now();
      reloads = reloads.filter((at) => t - at < windowMs);
      if (reloads.length >= max) {
        gaveUp = true;
        options.log('gave up', { reason, recent: reloads.length });
        options.giveUp();
        return;
      }
      reloads.push(t);
      options.log('reload', { reason, recent: reloads.length });
      schedule(options.reload, delayMs);
    },
  };
}
