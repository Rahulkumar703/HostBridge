import { z } from 'zod';
import { DEFAULT_HOSTBRIDGE_ENV, HOSTBRIDGE_ENVS, type HostBridgeEnv } from '@hostbridge/shared';

const DEV_ORIGINS = 'app://hostbridge,http://localhost:5173';

const envSchema = z.object({
  // dev: local services and defaults. preprod: private test setup (LiveKit address required).
  // prod: the deployed service (origins, proxy header and LiveKit address required).
  HOSTBRIDGE_ENV: z.enum(HOSTBRIDGE_ENVS).default(DEFAULT_HOSTBRIDGE_ENV),
  LIVEKIT_API_KEY: z.string().min(1),
  // The secret signs every room token, so refuse short ones.
  LIVEKIT_API_SECRET: z.string().min(32),
  LIVEKIT_URL: z
    .string()
    .regex(/^wss?:\/\//, 'must start with ws:// or wss://')
    .optional(),
  // Optional address the API itself uses to reach LiveKit (inside Docker: ws://livekit:7880).
  // LIVEKIT_URL stays the address handed to apps in tokens.
  LIVEKIT_INTERNAL_URL: z
    .string()
    .regex(/^wss?:\/\//, 'must start with ws:// or wss://')
    .optional(),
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
  env: HostBridgeEnv;
  livekit: { apiKey: string; apiSecret: string; url: string; internalUrl?: string };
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
  const isProd = data.HOSTBRIDGE_ENV === 'prod' || data.NODE_ENV === 'production';

  // Only dev may fall back to the local LiveKit server; elsewhere a missing address is a mistake.
  if (data.LIVEKIT_URL === undefined && data.HOSTBRIDGE_ENV !== 'dev') {
    throw new ConfigError(
      `Invalid configuration (LIVEKIT_URL: required in ${data.HOSTBRIDGE_ENV})`,
    );
  }
  if (isProd && data.LIVEKIT_URL !== undefined && !data.LIVEKIT_URL.startsWith('wss://')) {
    throw new ConfigError('Invalid configuration (LIVEKIT_URL: must be wss:// in prod)');
  }

  // The development origins are a default only outside production.
  if (data.ALLOWED_ORIGINS === undefined && isProd) {
    throw new ConfigError('Invalid configuration (ALLOWED_ORIGINS: required in production)');
  }
  // Without it every caller shares one rate-limit bucket (one attacker could lock everyone out).
  if (isProd && !data.TRUSTED_PROXY_HEADER?.trim()) {
    throw new ConfigError('Invalid configuration (TRUSTED_PROXY_HEADER: required in production)');
  }
  const origins = data.ALLOWED_ORIGINS ?? DEV_ORIGINS;

  return {
    env: data.HOSTBRIDGE_ENV,
    livekit: {
      apiKey: data.LIVEKIT_API_KEY,
      apiSecret: data.LIVEKIT_API_SECRET,
      url: data.LIVEKIT_URL ?? 'ws://127.0.0.1:7880',
      ...(data.LIVEKIT_INTERNAL_URL ? { internalUrl: data.LIVEKIT_INTERNAL_URL } : {}),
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
