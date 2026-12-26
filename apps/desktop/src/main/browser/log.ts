type Log = (event: string, data?: Record<string, string | number>) => void;

/**
 * Websites decide how often most browser events happen, so each event (and kind) is written once
 * per browser opening: a website cannot flood the log file.
 */
export function createOnceLog(write: Log): { log: Log; reset(): void } {
  const seen = new Set<string>();
  return {
    log(event, data) {
      const key = `${event}:${String(data?.['kind'] ?? data?.['permission'] ?? '')}`;
      if (seen.has(key)) return;
      seen.add(key);
      write(event, data);
    },
    reset: () => seen.clear(),
  };
}
