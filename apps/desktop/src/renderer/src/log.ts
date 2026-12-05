import type { LogEntry } from '@hostbridge/shared';

type Data = NonNullable<LogEntry['data']>;

/**
 * Sends one line to the app's log file (through the main process). Fire and forget: a missing
 * bridge (tests) or a failed write is ignored. Log only short facts: event names, ids, error
 * names, counts. Never tokens, passwords, room codes or what people said.
 */
function send(level: LogEntry['level'], scope: string, message: string, data?: Data): void {
  try {
    const bridge = (window as { hostbridge?: { log?: (entry: LogEntry) => Promise<void> } })
      .hostbridge;
    void bridge
      ?.log?.({ level, scope, message, ...(data ? { data } : {}) })
      ?.catch(() => undefined);
  } catch {
    // logging must never break the app
  }
}

export const log = {
  debug: (scope: string, message: string, data?: Data) => send('debug', scope, message, data),
  info: (scope: string, message: string, data?: Data) => send('info', scope, message, data),
  warn: (scope: string, message: string, data?: Data) => send('warn', scope, message, data),
  error: (scope: string, message: string, data?: Data) => send('error', scope, message, data),
};

/** A short description of an error that is safe to log (name and message, no stack). */
export function errorData(error: unknown): Data {
  if (error instanceof Error) {
    return { errName: error.name, errMessage: error.message.slice(0, 250) };
  }
  return { errName: typeof error, errMessage: String(error).slice(0, 250) };
}
