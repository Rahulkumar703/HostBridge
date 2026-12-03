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
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgres:// URL'),
  // Signs the 15-minute access tokens (HS256). Must be long and random.
  JWT_SECRET: z.string().min(32),
  // Origins of the desktop app that may call this API from a browser context (CORS).
  ALLOWED_ORIGINS: z.string().optional(),
  NODE_ENV: z.string().optional(),
  // Open registration (decision D-17) is protected by limits instead of an invite code.
  MAX_ACCOUNTS: z.coerce.number().int().min(1).default(100),
  MAX_OPEN_ROOMS_PER_ACCOUNT: z.coerce.number().int().min(1).default(3),
  MAX_ROOMS_PER_ACCOUNT_PER_DAY: z.coerce.number().int().min(1).default(20),
  // Name of the header that carries the real client address behind a trusted proxy, for rate
  // limiting. Leave empty unless a proxy that overwrites this header sits in front of the API.
  TRUSTED_PROXY_HEADER: z.string().optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export interface AppConfig {
  livekit: { apiKey: string; apiSecret: string; url: string };
  databaseUrl: string;
  jwtSecret: string;
  allowedOrigins: string[];
  limits: {
    maxAccounts: number;
    maxOpenRoomsPerAccount: number;
    maxRoomsPerAccountPerDay: number;
  };
  trustedProxyHeader: string | null;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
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
  const data = parsed.data;

  // The development origins are a default only outside production.
  if (data.ALLOWED_ORIGINS === undefined && data.NODE_ENV === 'production') {
    throw new ConfigError('Invalid configuration (ALLOWED_ORIGINS: required in production)');
  }
  // Without it every caller shares one rate-limit bucket (one attacker could lock everyone out).
  if (data.NODE_ENV === 'production' && !data.TRUSTED_PROXY_HEADER?.trim()) {
    throw new ConfigError('Invalid configuration (TRUSTED_PROXY_HEADER: required in production)');
  }
  const origins = data.ALLOWED_ORIGINS ?? DEV_ORIGINS;

  return {
    livekit: {
      apiKey: data.LIVEKIT_API_KEY,
      apiSecret: data.LIVEKIT_API_SECRET,
      url: data.LIVEKIT_URL,
    },
    databaseUrl: data.DATABASE_URL,
    jwtSecret: data.JWT_SECRET,
    allowedOrigins: origins
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    limits: {
      maxAccounts: data.MAX_ACCOUNTS,
      maxOpenRoomsPerAccount: data.MAX_OPEN_ROOMS_PER_ACCOUNT,
      maxRoomsPerAccountPerDay: data.MAX_ROOMS_PER_ACCOUNT_PER_DAY,
    },
    trustedProxyHeader: data.TRUSTED_PROXY_HEADER?.trim().toLowerCase() || null,
    logLevel: data.LOG_LEVEL,
  };
}
