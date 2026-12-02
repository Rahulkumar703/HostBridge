import pino, { type Logger } from 'pino';

export type { Logger };

/**
 * JSON logger. Secrets never reach the log: these paths are removed wherever they appear one
 * level deep. Prefer logging identifiers and event names, never request bodies.
 */
export function createLogger(level: string): Logger {
  return pino({
    level,
    redact: {
      paths: [
        'password',
        'passwordHash',
        'token',
        'accessToken',
        'refreshToken',
        'secret',
        'authorization',
        'code',
        '*.password',
        '*.passwordHash',
        '*.token',
        '*.accessToken',
        '*.refreshToken',
        '*.secret',
        '*.authorization',
        '*.code',
        'headers.authorization',
        'req.headers.authorization',
      ],
      censor: '[redacted]',
    },
  });
}
