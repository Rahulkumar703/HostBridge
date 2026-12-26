/**
 * Who has HostBridge open (ADR-0036). A running app asks for messages at least every 30 seconds
 * while its window is shown or a call is on, so a recent request means "online". Kept in memory
 * only: nothing about when somebody was online is stored, and after a restart it fills up again.
 */
export const ONLINE_MS = 75_000;

export interface Presence {
  seen(userId: string): void;
  /** Everybody seen within ONLINE_MS. */
  online(): string[];
}

export function createPresence(now: () => number = Date.now): Presence {
  const lastSeen = new Map<string, number>();
  return {
    seen(userId) {
      lastSeen.set(userId, now());
    },
    online() {
      const oldest = now() - ONLINE_MS;
      for (const [id, at] of lastSeen) if (at < oldest) lastSeen.delete(id);
      return [...lastSeen.keys()];
    },
  };
}
