import { z } from 'zod';

/** IPC channel names, `domain:action`. Every channel needs a schema here before it is used. */
export const IPC = {
  getAppInfo: 'app:getInfo',
  getConfig: 'app:getConfig',
  saveRefreshToken: 'auth:saveRefreshToken',
  loadRefreshToken: 'auth:loadRefreshToken',
  clearRefreshToken: 'auth:clear',
} as const;

/** Anything with a `parse` method that throws on invalid input (a Zod schema fits). */
export interface Schema<T> {
  parse(data: unknown): T;
}

/** Schema for channels that take no payload. */
export const noPayloadSchema = z.undefined();

export const appInfoSchema = z.object({
  name: z.string(),
  version: z.string(),
  platform: z.string(),
  /** Whether the window is excluded from screen capture right now. */
  contentProtection: z.boolean(),
});

export type AppInfo = z.infer<typeof appInfoSchema>;

/** Values the renderer needs from the main process's build-time configuration. */
export const appConfigSchema = z.object({
  /** Base URL of the HostBridge API, for example http://127.0.0.1:8787 (no trailing path). */
  apiUrl: z.string().regex(/^https?:\/\//, 'Expected an http:// or https:// URL'),
  /** LiveKit signaling URL (ws:// or wss://). A token that points elsewhere is refused. */
  livekitUrl: z.string().regex(/^wss?:\/\//, 'Expected a ws:// or wss:// URL'),
});

export type AppConfig = z.infer<typeof appConfigSchema>;

/**
 * The refresh token is kept encrypted by the main process (Windows DPAPI through Electron's
 * safeStorage). The renderer never sees any key; it only hands over and asks for the token.
 */
export const refreshTokenPayloadSchema = z.string().min(20).max(200);
/** True if the token was stored. False if encryption is not available on this PC. */
export const saveRefreshTokenResultSchema = z.boolean();
export const loadRefreshTokenResultSchema = z.string().min(20).max(200).nullable();

/** The only object the preload script exposes to the renderer (`window.hostbridge`). */
export interface HostBridgeApi {
  getAppInfo(): Promise<AppInfo>;
  getConfig(): Promise<AppConfig>;
  saveRefreshToken(token: string): Promise<boolean>;
  loadRefreshToken(): Promise<string | null>;
  clearRefreshToken(): Promise<void>;
}
