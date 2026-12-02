import { z } from 'zod';

/** IPC channel names, `domain:action`. Every channel needs a schema here before it is used. */
export const IPC = {
  getAppInfo: 'app:getInfo',
  getConfig: 'app:getConfig',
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

/** The only object the preload script exposes to the renderer (`window.hostbridge`). */
export interface HostBridgeApi {
  getAppInfo(): Promise<AppInfo>;
  getConfig(): Promise<AppConfig>;
}
