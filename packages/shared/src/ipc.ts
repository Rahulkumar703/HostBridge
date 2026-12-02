import { z } from 'zod';

/** IPC channel names, `domain:action`. Every channel needs a schema here before it is used. */
export const IPC = {
  getAppInfo: 'app:getInfo',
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

/** The only object the preload script exposes to the renderer (`window.hostbridge`). */
export interface HostBridgeApi {
  getAppInfo(): Promise<AppInfo>;
}
