import { z } from 'zod';
import { HOSTBRIDGE_ENVS } from './constants';

/**
 * Choosing the server (ADR-0021, replaces the list of ADR-0020). One built-in server is baked into
 * the build; the user may add servers by address. One selected server gives both the API and the
 * LiveKit address. The user picks by id.
 */
export const environmentIdSchema = z.enum(HOSTBRIDGE_ENVS);
export type EnvironmentId = z.infer<typeof environmentIdSchema>;

/** The id of the server built into this app. */
export const BUILTIN_SERVER_ID = 'builtin';

/** Most servers the user can save besides the built-in one. */
export const MAX_SAVED_SERVERS = 10;

/** "builtin" or the id of a saved server (the main process makes it from the address). */
export const serverIdSchema = z.string().regex(/^[a-z0-9-]{1,40}$/);
export type ServerId = z.infer<typeof serverIdSchema>;

/** The one selected server. It applies to the API and to LiveKit together. */
export const environmentSelectionSchema = z.object({ serverId: serverIdSchema });
export type EnvironmentSelection = z.infer<typeof environmentSelectionSchema>;

/**
 * An address the user types: a name or IP, with an optional API port ("100.64.0.5" or
 * "100.64.0.5:8787"). The app derives the API and LiveKit addresses from it.
 */
export const serverAddressSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:\d{1,5})?$/, 'Enter an IP address or name');
export type ServerAddress = z.infer<typeof serverAddressSchema>;

/** Health check of a typed address (the add dialog). */
export const checkServerAddressPayloadSchema = z.object({ address: serverAddressSchema });
export type CheckServerAddressPayload = z.infer<typeof checkServerAddressPayloadSchema>;

/** Health check of a known server by id (the tiles). */
export const checkServerPayloadSchema = z.object({ serverId: serverIdSchema });
export type CheckServerPayload = z.infer<typeof checkServerPayloadSchema>;

/** True only if the server answered the health API with status ok. No raw error text is passed on. */
export const checkServerAddressResultSchema = z.object({ reachable: z.boolean() });
export type CheckServerAddressResult = z.infer<typeof checkServerAddressResultSchema>;

/** A server the user added. */
export const savedServerSchema = z.object({ id: serverIdSchema, address: serverAddressSchema });
export type SavedServer = z.infer<typeof savedServerSchema>;

/** Adds a server. Without `force` the main process checks the address first and refuses if it is silent. */
export const addServerPayloadSchema = z.object({
  address: serverAddressSchema,
  force: z.boolean(),
});
export type AddServerPayload = z.infer<typeof addServerPayloadSchema>;

export const removeServerPayloadSchema = z.object({ serverId: serverIdSchema });
export type RemoveServerPayload = z.infer<typeof removeServerPayloadSchema>;

/** The list after an add or remove, and the selection that applies from the next start. */
export const serverListResultSchema = z.object({
  servers: z.array(savedServerSchema).max(MAX_SAVED_SERVERS),
  selection: environmentSelectionSchema,
});
export type ServerListResult = z.infer<typeof serverListResultSchema>;

export const environmentStateSchema = z.object({
  /** The server this build was made with: the default tile, never editable. */
  builtin: z.object({
    env: environmentIdSchema,
    apiUrl: z
      .string()
      .regex(/^https?:\/\//)
      .max(300),
    livekitUrl: z
      .string()
      .regex(/^wss?:\/\//)
      .max(300),
  }),
  /** Servers the user added (always empty in a prod build). */
  servers: z.array(savedServerSchema).max(MAX_SAVED_SERVERS),
  /** False in a prod build: prod only uses its https/wss addresses, so adding one is not offered. */
  customAllowed: z.boolean(),
  /** What will be used from the next start. */
  selection: environmentSelectionSchema,
  /** What this running app uses now. */
  active: environmentSelectionSchema,
});
export type EnvironmentState = z.infer<typeof environmentStateSchema>;

/** A change takes effect at the next start. */
export const setEnvironmentSelectionResultSchema = z.object({ restartRequired: z.literal(true) });
export type SetEnvironmentSelectionResult = z.infer<typeof setEnvironmentSelectionResultSchema>;
