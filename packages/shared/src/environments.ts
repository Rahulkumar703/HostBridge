import { z } from 'zod';
import { HOSTBRIDGE_ENVS } from './constants';

/**
 * Choosing the API and LiveKit address from a fixed list (ADR-0020). The list holds the dev,
 * preprod and prod addresses baked into the build; the user picks by id, never types a URL.
 */
export const environmentIdSchema = z.enum(HOSTBRIDGE_ENVS);
export type EnvironmentId = z.infer<typeof environmentIdSchema>;

/** Labels shown in the two dropdowns. */
export const ENVIRONMENT_LABELS: Record<EnvironmentId, string> = {
  dev: 'Local (dev)',
  preprod: 'Preprod (Tailscale)',
  prod: 'Prod',
};

/** One row of the list. A null address is shown as "Not set" and cannot be chosen. */
export const environmentChoiceSchema = z.object({
  id: environmentIdSchema,
  label: z.string().min(1).max(60),
  apiUrl: z
    .string()
    .regex(/^https?:\/\//)
    .max(300)
    .nullable(),
  livekitUrl: z
    .string()
    .regex(/^wss?:\/\//)
    .max(300)
    .nullable(),
  /** True if at least one of the two addresses is set. The API list uses `apiUrl`, LiveKit `livekitUrl`. */
  selectable: z.boolean(),
});
export type EnvironmentChoice = z.infer<typeof environmentChoiceSchema>;

/** The two choices: which environment's API address and which one's LiveKit address to use. */
export const environmentSelectionSchema = z.object({
  apiId: environmentIdSchema,
  livekitId: environmentIdSchema,
});
export type EnvironmentSelection = z.infer<typeof environmentSelectionSchema>;

/**
 * An address the user types when the host PC's address changed: a name or IP, with an optional API
 * port ("100.64.0.5" or "100.64.0.5:8787"). The app derives the API and LiveKit addresses from it.
 */
export const serverAddressSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:\d{1,5})?$/, 'Enter an IP address or name');
export type ServerAddress = z.infer<typeof serverAddressSchema>;

/** Payload of "save my own server address"; null goes back to the built-in list. */
export const setServerAddressPayloadSchema = z.object({ address: serverAddressSchema.nullable() });
export type SetServerAddressPayload = z.infer<typeof setServerAddressPayloadSchema>;

/** Payload of the health check of a typed address. */
export const checkServerAddressPayloadSchema = z.object({ address: serverAddressSchema });
export type CheckServerAddressPayload = z.infer<typeof checkServerAddressPayloadSchema>;

/** True only if the address answered the health API with status ok. No raw error text is passed on. */
export const checkServerAddressResultSchema = z.object({ reachable: z.boolean() });
export type CheckServerAddressResult = z.infer<typeof checkServerAddressResultSchema>;

export const environmentStateSchema = z.object({
  choices: z.array(environmentChoiceSchema).max(HOSTBRIDGE_ENVS.length),
  /** The user's own saved server address, used instead of the list; null when none. */
  customAddress: serverAddressSchema.nullable(),
  /** False in a prod build: prod only uses its https/wss addresses, so typing one is not offered. */
  customAllowed: z.boolean(),
  /** What will be used from the next start (saved choice, or the build's default). */
  selection: environmentSelectionSchema,
  /** What this running app uses now. */
  active: environmentSelectionSchema,
  /** The environment this build was made for; the default for both choices. */
  buildEnv: environmentIdSchema,
});
export type EnvironmentState = z.infer<typeof environmentStateSchema>;

/** A change takes effect at the next start. */
export const setEnvironmentSelectionResultSchema = z.object({ restartRequired: z.literal(true) });
export type SetEnvironmentSelectionResult = z.infer<typeof setEnvironmentSelectionResultSchema>;
