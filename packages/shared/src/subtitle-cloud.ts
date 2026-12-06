import { z } from 'zod';

/** Optional cloud speech engine (ADR-0018). The local engine (ADR-0016) is the default. */
export const SUBTITLE_ENGINES = ['local', 'cloud'] as const;
export const subtitleEngineSchema = z.enum(SUBTITLE_ENGINES);
export type SubtitleEngine = z.infer<typeof subtitleEngineSchema>;
export const DEFAULT_SUBTITLE_ENGINE: SubtitleEngine = 'local';

/**
 * AssemblyAI streaming model. It code-switches between its languages (Hindi and English included)
 * by itself. Live test 2026-12-06: steering with `language_codes` ['hi','en'] or ['en','hi'] made
 * English speech come out in Devanagari, so no language is forced.
 */
export const SUBTITLE_CLOUD_MODEL = 'universal-3-6-pro';
/** List price per hour of open session, USD (AssemblyAI pricing page, checked 2026-12-06). */
export const SUBTITLE_CLOUD_PRICE_PER_HOUR = 0.45;
export const SUBTITLE_CLOUD_MAX_KEYS = 20;
/** Credit a new AssemblyAI account gets (billing page, checked 2026-12-06); used for the usage bar. */
export const SUBTITLE_CLOUD_FREE_CREDIT_USD = 50;

/** The user's name for a key ("Account 3", "test"). Plain text. */
export const subtitleKeyLabelSchema = z.string().trim().min(1).max(40);
/** A pasted API key. Letters, digits, dash and underscore only; never logged or returned. */
export const subtitleKeySecretSchema = z
  .string()
  .trim()
  .min(16)
  .max(80)
  .regex(/^[A-Za-z0-9_-]+$/, 'Unexpected characters in key');
export const subtitleKeyIdSchema = z
  .string()
  .min(8)
  .max(64)
  .regex(/^[A-Za-z0-9-]+$/);

export const subtitleKeyAddSchema = z.object({
  label: subtitleKeyLabelSchema,
  key: subtitleKeySecretSchema,
});
export type SubtitleKeyAdd = z.infer<typeof subtitleKeyAddSchema>;
export const subtitleKeyRenameSchema = z.object({
  id: subtitleKeyIdSchema,
  label: subtitleKeyLabelSchema,
});
export const subtitleKeyMoveSchema = z.object({
  id: subtitleKeyIdSchema,
  direction: z.enum(['up', 'down']),
});
/** Choosing the cloud engine needs `confirmed: true` (the user saw the privacy notice). */
export const subtitleSetEngineSchema = z.object({
  engine: subtitleEngineSchema,
  confirmed: z.boolean(),
});

export const SUBTITLE_KEY_STATES = ['ready', 'exhausted', 'invalid', 'cooldown'] as const;

/** What the page may know about a saved key. Never the key itself. */
export const subtitleKeyViewSchema = z.object({
  id: subtitleKeyIdSchema,
  label: subtitleKeyLabelSchema,
  /** Last 4 characters. */
  tail: z.string().max(4),
  state: z.enum(SUBTITLE_KEY_STATES),
  /** Short plain reason for a state other than ready. */
  reason: z.string().max(120).optional(),
  /** Counted by HostBridge on this PC for the current UTC month; not an AssemblyAI figure. */
  usage: z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    audioSeconds: z.number().min(0),
    billedSeconds: z.number().min(0),
    /** billedSeconds at the list price; an estimate. */
    estimatedUsd: z.number().min(0),
  }),
});
export type SubtitleKeyView = z.infer<typeof subtitleKeyViewSchema>;

export const subtitleCloudStateSchema = z.object({
  engine: subtitleEngineSchema,
  /** Whether the keys can be stored encrypted on this PC. */
  encryptionAvailable: z.boolean(),
  keys: z.array(subtitleKeyViewSchema).max(SUBTITLE_CLOUD_MAX_KEYS),
  /** The key the running cloud session uses, if any. */
  activeKeyId: subtitleKeyIdSchema.optional(),
});
export type SubtitleCloudState = z.infer<typeof subtitleCloudStateSchema>;

/** The `window.hostbridge.subtitles` cloud part. */
export interface SubtitleCloudApi {
  getCloudState(): Promise<SubtitleCloudState>;
  /** Cloud needs `confirmed: true` and at least one key. Applies next time subtitles start. */
  setEngine(engine: SubtitleEngine, confirmed: boolean): Promise<void>;
  addKey(label: string, key: string): Promise<void>;
  renameKey(id: string, label: string): Promise<void>;
  removeKey(id: string): Promise<void>;
  moveKey(id: string, direction: 'up' | 'down'): Promise<void>;
  /** Clears exhausted or invalid marks so the keys are tried again. */
  recheckKeys(): Promise<void>;
  onCloudState(listener: (state: SubtitleCloudState) => void): () => void;
}

/** Shape of the encrypted key file in main (never sent over IPC; it holds the secrets). */
export const SUBTITLE_KEY_STATE_ENUM = z.enum(SUBTITLE_KEY_STATES);
export const subtitleKeyRecordSchema = z.object({
  id: subtitleKeyIdSchema,
  label: subtitleKeyLabelSchema,
  secret: z.string().min(1),
  state: SUBTITLE_KEY_STATE_ENUM,
  reason: z.string().max(120).optional(),
  cooldownUntil: z.number().optional(),
  usage: z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    audioSeconds: z.number().min(0),
    billedSeconds: z.number().min(0),
  }),
});
export type SubtitleKeyRecord = z.infer<typeof subtitleKeyRecordSchema>;
export const subtitleKeyFileSchema = z.object({
  v: z.literal(1),
  keys: z.array(subtitleKeyRecordSchema).max(50),
});
