import { z } from 'zod';

const DEV_ORIGINS = 'app://hostbridge,http://localhost:5173';

const envSchema = z.object({
  LIVEKIT_API_KEY: z.string().min(1),
  // The secret signs every room token, so refuse short ones.
  LIVEKIT_API_SECRET: z.string().min(32),
  LIVEKIT_URL: z
    .string()
    .regex(/^wss?:\/\//, 'must start with ws:// or wss://')
    .default('ws://127.0.0.1:7880'),
  // Origins of the desktop app that may call this API from a browser context (CORS).
  ALLOWED_ORIGINS: z.string().optional(),
  NODE_ENV: z.string().optional(),
  // Token issuing has no rate limit and no room size limit yet (planned for M2). Until then
  // the API refuses to start unless this is set, so it cannot be deployed by accident.
  HOSTBRIDGE_ALLOW_UNLIMITED_TOKENS: z
    .string({
      error:
        'Token rate limiting is not built yet. Set HOSTBRIDGE_ALLOW_UNLIMITED_TOKENS=dev, for local development only',
    })
    .refine((value) => value === 'dev', {
      error: 'must be exactly "dev" (local development only)',
    }),
});

export interface AppConfig {
  livekit: { apiKey: string; apiSecret: string; url: string };
  allowedOrigins: string[];
}

/** Thrown when the environment is wrong. The message names variables, never their values. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/** Reads and validates the configuration once, at start. Fails fast with a clear message. */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`)
      .join('; ');
    throw new ConfigError(`Invalid configuration (${problems})`);
  }
  const { LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL, ALLOWED_ORIGINS, NODE_ENV } =
    parsed.data;

  // The development origins are a default only outside production.
  if (ALLOWED_ORIGINS === undefined && NODE_ENV === 'production') {
    throw new ConfigError('Invalid configuration (ALLOWED_ORIGINS: required in production)');
  }
  const origins = ALLOWED_ORIGINS ?? DEV_ORIGINS;

  return {
    livekit: { apiKey: LIVEKIT_API_KEY, apiSecret: LIVEKIT_API_SECRET, url: LIVEKIT_URL },
    allowedOrigins: origins
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  };
}
