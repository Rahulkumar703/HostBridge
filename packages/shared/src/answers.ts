import { z } from 'zod';
import { failureKindSchema } from './errorMessages';

/**
 * Realtime answers (spec: docs/product/REALTIME_ANSWERS.md, ADR-0019). Keys stay in main. The four context
 * fields are stored in main and shown only in the settings page (ADR-0022); the page gets key views
 * (label and last 4) and answer text.
 */

export const ANSWER_PROVIDER_IDS = ['gemini', 'groq'] as const;
export const answerProviderIdSchema = z.enum(ANSWER_PROVIDER_IDS);
export type AnswerProviderId = z.infer<typeof answerProviderIdSchema>;

export const ANSWER_MODES = ['questions', 'every'] as const;
export const answerModeSchema = z.enum(ANSWER_MODES);
export type AnswerMode = z.infer<typeof answerModeSchema>;

/** Round-robin over several keys (one switch per key list). In memory only; old files lack it. */
export const answerRotateKeysSchema = z.object({
  gemini: z.boolean().default(true),
  groq: z.boolean().default(true),
  subtitles: z.boolean().default(true),
});
export type AnswerRotateKeys = z.infer<typeof answerRotateKeysSchema>;
export const DEFAULT_ROTATE_KEYS: AnswerRotateKeys = { gemini: true, groq: true, subtitles: true };

/** How long a pause counts as "finished asking" before an answer starts (fewer split questions). */
export const ANSWER_WAIT_VALUES = ['short', 'normal', 'long'] as const;
export const answerWaitSchema = z.enum(ANSWER_WAIT_VALUES);
export type AnswerWait = z.infer<typeof answerWaitSchema>;
export const ANSWER_WAIT_MS: Record<AnswerWait, number> = { short: 1500, normal: 2500, long: 4000 };

export const answerSettingsSchema = z.object({
  /** Wait this long after the speaker stops before answering. Old files lack it. */
  waitAfterSpeech: answerWaitSchema.default('normal'),
  rotateKeys: answerRotateKeysSchema.default(DEFAULT_ROTATE_KEYS),
  enabled: z.boolean(),
  mode: answerModeSchema,
  /** Shared-screen sound counts as a source (decision 2). */
  includeShareAudio: z.boolean(),
  /** Answer questions on their own. Off: only "Answer this line" works. Old files lack it. */
  autoAnswer: z.boolean().default(false),
  /** Which provider to try first; every provider appears at most once. */
  providerOrder: z
    .array(answerProviderIdSchema)
    .min(1)
    .max(ANSWER_PROVIDER_IDS.length)
    .refine((order) => new Set(order).size === order.length, 'Duplicate provider'),
});
export type AnswerSettings = z.infer<typeof answerSettingsSchema>;
export const DEFAULT_ANSWER_SETTINGS: AnswerSettings = {
  enabled: false,
  mode: 'questions',
  includeShareAudio: true,
  autoAnswer: false,
  rotateKeys: DEFAULT_ROTATE_KEYS,
  waitAfterSpeech: 'normal',
  providerOrder: ['groq', 'gemini'],
};

export { DEFAULT_ANSWER_INSTRUCTIONS } from './answerPrompt';

/** Character caps (decision 5; raised in ADR-0022). Single source of truth. */
export const ANSWER_CONTEXT_LIMITS = {
  introduction: 4000,
  resume: 20000,
  project: 20000,
  instructions: 16000,
} as const;

export const answerContextSchema = z.object({
  introduction: z.string().max(ANSWER_CONTEXT_LIMITS.introduction),
  resume: z.string().max(ANSWER_CONTEXT_LIMITS.resume),
  project: z.string().max(ANSWER_CONTEXT_LIMITS.project),
  instructions: z.string().max(ANSWER_CONTEXT_LIMITS.instructions),
});
export type AnswerContext = z.infer<typeof answerContextSchema>;
/** What the page sends: only the fields it edited. Omitted = unchanged, empty string = clear. */
export const answerContextUpdateSchema = answerContextSchema.partial();
export type AnswerContextUpdate = z.infer<typeof answerContextUpdateSchema>;
export const EMPTY_ANSWER_CONTEXT: AnswerContext = {
  introduction: '',
  resume: '',
  project: '',
  instructions: '',
};

/** Counters for the form (lengths only). */
export const answerContextLengthsSchema = z.object({
  introduction: z.number().int().min(0),
  resume: z.number().int().min(0),
  project: z.number().int().min(0),
  instructions: z.number().int().min(0),
});
export type AnswerContextLengths = z.infer<typeof answerContextLengthsSchema>;

export const ANSWER_MAX_KEYS_PER_PROVIDER = 20;
export const ANSWER_KEY_STATES = ['ready', 'exhausted', 'invalid', 'cooldown'] as const;
export const answerKeyStateSchema = z.enum(ANSWER_KEY_STATES);

export const answerKeyIdSchema = z
  .string()
  .min(8)
  .max(64)
  .regex(/^[A-Za-z0-9-]+$/);
export const answerKeyLabelSchema = z.string().trim().min(1).max(40);
/** A pasted API key. Never logged or returned. */
export const answerKeySecretSchema = z
  .string()
  .trim()
  .min(8)
  .max(256)
  .regex(/^[A-Za-z0-9_.-]+$/, 'Unexpected characters in key');

/** What the page may know about a saved key. Never the key itself. */
export const answerKeyViewSchema = z.object({
  id: answerKeyIdSchema,
  label: answerKeyLabelSchema,
  last4: z.string().max(4),
  enabled: z.boolean(),
  state: answerKeyStateSchema,
  /** Epoch ms when a cooldown or used-up quota ends (state cooldown or exhausted). */
  resetsAt: z.number().optional(),
  /** Answer requests sent with this key (counted here; the providers offer no usage lookup). */
  usage: z.object({ today: z.number().int().min(0), month: z.number().int().min(0) }).optional(),
  /** Exact daily request numbers the provider reported on its last reply (Groq). Not for Gemini. */
  quota: z
    .object({
      limit: z.number().int().min(1),
      remaining: z.number().int().min(0),
      /** Epoch ms when the daily counter resets, when the provider said. */
      resetsAt: z.number().optional(),
    })
    .optional(),
});
export type AnswerKeyView = z.infer<typeof answerKeyViewSchema>;

/** Inputs. The raw key goes in once, through `answerKeyAddSchema`, and never comes out. */
export const answerKeyAddSchema = z.object({
  provider: answerProviderIdSchema,
  label: answerKeyLabelSchema,
  key: answerKeySecretSchema,
});
export type AnswerKeyAdd = z.infer<typeof answerKeyAddSchema>;
export const answerKeyRefSchema = z.object({
  provider: answerProviderIdSchema,
  id: answerKeyIdSchema,
});
export type AnswerKeyRef = z.infer<typeof answerKeyRefSchema>;
export const answerKeyEnableSchema = answerKeyRefSchema.extend({ enabled: z.boolean() });
export type AnswerKeyEnable = z.infer<typeof answerKeyEnableSchema>;
export const answerKeyRenameSchema = answerKeyRefSchema.extend({ label: answerKeyLabelSchema });
export type AnswerKeyRename = z.infer<typeof answerKeyRenameSchema>;
export const answerKeyMoveSchema = answerKeyRefSchema.extend({ direction: z.enum(['up', 'down']) });
export type AnswerKeyMove = z.infer<typeof answerKeyMoveSchema>;
/** Turning answering on needs `confirmed: true` (RA-01). */
export const answerSetSettingsSchema = z.object({
  settings: answerSettingsSchema,
  confirmed: z.boolean(),
});
export const answerProviderQuerySchema = z.object({ provider: answerProviderIdSchema });
/** "Answer this" names a subtitle line; main looks the text up itself (the page cannot inject text). */
export const answerThisSchema = z.object({ lineId: z.string().min(1).max(128) });

/** Shape of one provider's encrypted key file in main (holds the secrets; never sent over IPC). */
export const answerKeyRecordSchema = z.object({
  id: answerKeyIdSchema,
  label: answerKeyLabelSchema,
  secret: z.string().min(1),
  enabled: z.boolean(),
  state: answerKeyStateSchema,
  /** Epoch ms: cooldown or used-up quota ends. */
  until: z.number().optional(),
  /** Request counts with the local day (YYYY-MM-DD) and month (YYYY-MM) they belong to. */
  usage: z
    .object({
      day: z.string().max(10),
      dayCount: z.number().int().min(0),
      month: z.string().max(7),
      monthCount: z.number().int().min(0),
    })
    .optional(),
  /** The provider's own daily request numbers from its last reply, with when we saw them. */
  quota: z
    .object({
      limit: z.number().int().min(1),
      remaining: z.number().int().min(0),
      /** Epoch ms of the reply; a reset time passed since then means the counter is full again. */
      resetsAt: z.number().optional(),
    })
    .optional(),
});
export type AnswerKeyRecord = z.infer<typeof answerKeyRecordSchema>;
export const answerKeyFileSchema = z.object({
  v: z.literal(1),
  keys: z.array(answerKeyRecordSchema).max(ANSWER_MAX_KEYS_PER_PROVIDER),
});

export const ANSWER_STATUS_STATES = ['off', 'idle', 'answering', 'unavailable'] as const;

/** Events main sends to the window. `done` carries no text: the page has the deltas. */
export const answerEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('started'),
    id: z.string().min(1).max(64),
    question: z.string().max(4000),
    provider: answerProviderIdSchema,
    model: z.string().max(100),
    /** The key's name, never its value (RA-27). */
    keyLabel: answerKeyLabelSchema,
  }),
  z.object({ type: z.literal('delta'), id: z.string().min(1).max(64), text: z.string().max(4000) }),
  z.object({ type: z.literal('done'), id: z.string().min(1).max(64) }),
  z.object({
    type: z.literal('failed'),
    id: z.string().min(1).max(64),
    /** A plain sentence with a next step (RA-15). */
    message: z.string().max(400),
    /** Why it failed; the page words it itself with `describeFailure`. Old senders omit it. */
    kind: failureKindSchema.optional(),
    provider: answerProviderIdSchema.optional(),
    retryMinutes: z.number().int().min(0).max(100000).optional(),
  }),
  z.object({
    type: z.literal('status'),
    state: z.enum(ANSWER_STATUS_STATES),
    message: z.string().max(400).optional(),
    kind: failureKindSchema.optional(),
    provider: answerProviderIdSchema.optional(),
    retryMinutes: z.number().int().min(0).max(100000).optional(),
  }),
]);
export type AnswerEvent = z.infer<typeof answerEventSchema>;

/** Channel names (stage 2 registers them through `handle()`). */
export const ANSWER_IPC = {
  getSettings: 'answers:get-settings',
  setSettings: 'answers:set-settings',
  getContextLengths: 'answers:get-context-lengths',
  getContext: 'answers:get-context',
  setContext: 'answers:set-context',
  getKeys: 'answers:get-keys',
  addKey: 'answers:add-key',
  removeKey: 'answers:remove-key',
  enableKey: 'answers:enable-key',
  renameKey: 'answers:rename-key',
  moveKey: 'answers:move-key',
  recheckKeys: 'answers:recheck-keys',
  answerThis: 'answers:answer-this',
  cancel: 'answers:cancel',
  event: 'answers:event',
} as const;

/** The `window.hostbridge.answers` part (stage 2 adds it to `HostBridgeApi`). */
export interface AnswersApi {
  getSettings(): Promise<AnswerSettings>;
  /** Turning answering on needs `confirmed: true`. */
  setSettings(settings: AnswerSettings, confirmed: boolean): Promise<void>;
  getContextLengths(): Promise<AnswerContextLengths>;
  /** The saved context (empty strings when none), for the settings form only (ADR-0022). Never log it. */
  getContext(): Promise<AnswerContext>;
  /** Stored encrypted in main. Omitted fields stay as they are; an empty string clears one. */
  setContext(context: Partial<AnswerContext>): Promise<void>;
  getKeys(provider: AnswerProviderId): Promise<AnswerKeyView[]>;
  addKey(input: AnswerKeyAdd): Promise<void>;
  removeKey(input: AnswerKeyRef): Promise<void>;
  enableKey(input: AnswerKeyEnable): Promise<void>;
  renameKey(input: AnswerKeyRename): Promise<void>;
  moveKey(input: AnswerKeyMove): Promise<void>;
  /** Clears exhausted, invalid and cooldown marks of one provider. */
  recheckKeys(provider: AnswerProviderId): Promise<void>;
  answerThis(lineId: string): Promise<void>;
  cancel(): Promise<void>;
  onEvent(listener: (event: AnswerEvent) => void): () => void;
}
