import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { appendFile, mkdir, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { LogEntry } from '@hostbridge/shared';

export type LogLevel = LogEntry['level'];
const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

/** The log file is renamed to hostbridge.1.log (replacing the old one) when it grows past this. */
export const MAX_LOG_BYTES = 2 * 1024 * 1024;
/** Lines waiting to be written are dropped (counted) beyond this many bytes. */
export const MAX_BUFFER_BYTES = 256 * 1024;
const FLUSH_DELAY_MS = 250;
/** Lines from the page: at most this many per window; the rest are dropped and counted. */
export const UI_LINES_PER_WINDOW = 30;
export const UI_WINDOW_MS = 1000;

const SECRET_KEY = 'token|secret|password|authorization|cookie';
const SECRET_KEY_RE = new RegExp(SECRET_KEY, 'i');

/** Removes anything that looks like a secret from text before it is written. */
export function redactText(text: string): string {
  return (
    text
      .replace(/eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{4,}/g, '[jwt]') // JSON web tokens (API and LiveKit)
      // JSON forms: "refreshToken":"...", \"password\": \"...\" (also escaped inside a JSON string)
      .replace(
        new RegExp(
          `("?\\\\?"?[\\w.-]*(?:${SECRET_KEY})[\\w.-]*\\\\?"?\\s*:\\s*\\\\?")[^"\\\\]*`,
          'gi',
        ),
        '$1[redacted]',
      )
      // key=value and key: value forms
      .replace(
        new RegExp(
          `([\\w-]*(?:${SECRET_KEY})[\\w-]*)(=|:\\s+)(?!\\[redacted\\]|Bearer\\b)([^&\\s"']+)`,
          'gi',
        ),
        '$1$2[redacted]',
      )
      .replace(/Bearer\s+[\w.~+/-]+=*/gi, 'Bearer [redacted]')
      // Long base64url runs: opaque tokens and keys (a UUID is 36 characters and stays readable)
      .replace(/[A-Za-z0-9_-]{40,}/g, '[redacted]')
  );
}

/** Redacts a data record by key name first, then by value text. */
function redactData(data: NonNullable<LogEntry['data']>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    out[key] = SECRET_KEY_RE.test(key)
      ? '[redacted]'
      : typeof value === 'string'
        ? redactText(value)
        : value;
  }
  return out;
}

export interface Logger {
  debug(scope: string, message: string, data?: LogEntry['data']): void;
  info(scope: string, message: string, data?: LogEntry['data']): void;
  warn(scope: string, message: string, data?: LogEntry['data']): void;
  error(scope: string, message: string, data?: LogEntry['data']): void;
  write(source: 'main' | 'ui', entry: LogEntry): void;
  /** Writes everything waiting, now and in order (call before the app quits). */
  flushSync(): void;
  /** Resolves when everything queued so far is written (tests, shutdown). */
  flush(): Promise<void>;
  /** Full path of the current log file (shown to the user when they need to send it). */
  readonly file: string;
}

/**
 * A plain text log, one JSON line per event, in the app's data folder. Lines are buffered in
 * memory and written asynchronously (never a disk write on the caller's turn); the file size is
 * tracked in memory so the file is not measured on every line. It never throws: a log that cannot
 * be written must not break the app. Lines from the page are rate limited.
 */
export function createLogger(dir: string, level: LogLevel = 'debug', now = Date.now): Logger {
  const file = join(dir, 'hostbridge.log');
  const older = join(dir, 'hostbridge.1.log');
  let buffer: string[] = [];
  let bufferBytes = 0;
  let dropped = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let chain: Promise<void> = Promise.resolve();
  /** Bytes in the current file; unknown (-1) until the first write looks at the disk. */
  let fileBytes = -1;
  let uiWindowStart = 0;
  let uiCount = 0;
  let uiDropped = 0;

  const enqueue = (source: 'main' | 'ui', entry: LogEntry): void => {
    try {
      const line =
        JSON.stringify({
          t: new Date(now()).toISOString(),
          l: entry.level,
          src: source,
          scope: entry.scope,
          msg: redactText(entry.message),
          ...(entry.data ? { data: redactData(entry.data) } : {}),
        }) + '\n';
      if (bufferBytes + line.length > MAX_BUFFER_BYTES) {
        dropped++;
        return;
      }
      buffer.push(line);
      bufferBytes += line.length;
    } catch {
      // never break the app because of the log
    }
  };

  /** Takes what is waiting, with a note about dropped lines. */
  const take = (): string => {
    if (dropped > 0) {
      const n = dropped;
      dropped = 0;
      buffer.push(
        JSON.stringify({
          t: new Date(now()).toISOString(),
          l: 'warn',
          src: 'main',
          scope: 'log',
          msg: 'lines dropped',
          data: { count: n },
        }) + '\n',
      );
    }
    const text = buffer.join('');
    buffer = [];
    bufferBytes = 0;
    return text;
  };

  const flush = (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    chain = chain.then(async () => {
      const text = take();
      if (!text) return;
      try {
        await mkdir(dir, { recursive: true });
        if (fileBytes < 0)
          fileBytes = await stat(file).then(
            (s) => s.size,
            () => 0,
          );
        if (fileBytes > MAX_LOG_BYTES) {
          await rename(file, older);
          fileBytes = 0;
        }
        await appendFile(file, text);
        fileBytes += Buffer.byteLength(text);
      } catch {
        // never break the app because of the log
      }
    });
    return chain;
  };

  const flushSync = (): void => {
    clearTimeout(timer);
    timer = undefined;
    const text = take();
    if (!text) return;
    try {
      mkdirSync(dir, { recursive: true });
      try {
        if (statSync(file).size > MAX_LOG_BYTES) renameSync(file, older);
      } catch {
        // no file yet
      }
      appendFileSync(file, text);
      fileBytes = -1; // measure again next time
    } catch {
      // never break the app because of the log
    }
  };

  const schedule = (): void => {
    if (timer) return;
    timer = setTimeout(() => void flush(), FLUSH_DELAY_MS);
    timer.unref?.(); // never keeps the app alive
  };

  const write = (source: 'main' | 'ui', entry: LogEntry): void => {
    if (ORDER[entry.level] < ORDER[level]) return;
    if (source === 'ui') {
      const t = now();
      if (t - uiWindowStart >= UI_WINDOW_MS) {
        if (uiDropped > 0) {
          enqueue('main', {
            level: 'warn',
            scope: 'log',
            message: 'page log lines dropped',
            data: { count: uiDropped },
          });
        }
        uiWindowStart = t;
        uiCount = 0;
        uiDropped = 0;
      }
      if (++uiCount > UI_LINES_PER_WINDOW) {
        uiDropped++;
        return;
      }
    }
    enqueue(source, entry);
    schedule();
  };
  const at =
    (l: LogLevel) =>
    (scope: string, message: string, data?: LogEntry['data']): void =>
      write('main', { level: l, scope, message, ...(data ? { data } : {}) });

  return {
    debug: at('debug'),
    info: at('info'),
    warn: at('warn'),
    error: at('error'),
    write,
    flush,
    flushSync,
    file,
  };
}
