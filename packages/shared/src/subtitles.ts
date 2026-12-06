import { z } from 'zod';
import { subtitleEngineSchema, type SubtitleCloudApi } from './subtitle-cloud';

/** Audio the subtitle engine accepts: 16 kHz, mono, 16-bit signed samples (ADR-0016). */
export const SUBTITLE_SAMPLE_RATE = 16_000;
/** The renderer sends 100 ms chunks (1600 samples). Anything above 1 second is refused. */
export const SUBTITLE_MAX_CHUNK_SAMPLES = SUBTITLE_SAMPLE_RATE;
/** At most this many sources are recognised at once (CPU and memory budget). */
export const SUBTITLE_MAX_STREAMS = 3;
/** Longest text of one subtitle line. */
export const SUBTITLE_MAX_TEXT = 1000;

/** Identifies one audio source (a speaker or a shared screen's sound). Plain id, never a name. */
export const subtitleSourceIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9:_.\-@]+$/, 'Unexpected characters in source id');

/** Message the renderer side puts on the audio port. */
export const subtitlePcmMessageSchema = z.object({
  sourceId: subtitleSourceIdSchema,
  pcm: z
    .instanceof(Int16Array)
    .refine(
      (a) => a.length > 0 && a.length <= SUBTITLE_MAX_CHUNK_SAMPLES,
      'Chunk size not allowed',
    ),
});
export type SubtitlePcmMessage = z.infer<typeof subtitlePcmMessageSchema>;

/** One piece of recognised text. `seq` counts lines per source; `final` ends the line. */
export const subtitleTextSchema = z.object({
  sourceId: subtitleSourceIdSchema,
  seq: z.number().int().min(0),
  text: z.string().max(SUBTITLE_MAX_TEXT),
  final: z.boolean(),
  /**
   * Unused since the VAD design (every line is final and new). Kept so older consumers still
   * parse; when true, `text` replaces the final line with the same sourceId and seq.
   */
  replaces: z.boolean().optional(),
});
export type SubtitleText = z.infer<typeof subtitleTextSchema>;

/**
 * Sent on the same port as the text lines: the voice activity detector heard speech start
 * (`speaking: true`) or end (`false`) for one source. Text for that phrase follows 0.4 to 0.8 s
 * after `false`. Only changes are sent.
 */
export const subtitleListeningSchema = z.object({
  type: z.literal('listening'),
  sourceId: subtitleSourceIdSchema,
  speaking: z.boolean(),
});
export type SubtitleListening = z.infer<typeof subtitleListeningSchema>;

/** Words the user wants recognised and spelled right (names, tools). Stored in the settings file. */
export const SUBTITLE_MAX_USER_TERMS = 200;
export const SUBTITLE_MAX_USER_TERM_LENGTH = 60;
export const subtitleUserTermsSchema = z
  .array(z.string().max(SUBTITLE_MAX_USER_TERM_LENGTH))
  .max(SUBTITLE_MAX_USER_TERMS);

export const subtitleStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('off') }),
  z.object({ state: z.literal('downloading'), percent: z.number().min(0).max(100) }),
  z.object({ state: z.literal('loading') }),
  /** `message` explains a fallback, for example "Using the fast model only". */
  z.object({
    state: z.literal('on'),
    message: z.string().max(300).optional(),
    /** Which engine makes the text: 'cloud' means call audio is sent to AssemblyAI (ADR-0018). */
    engine: subtitleEngineSchema.optional(),
  }),
  z.object({ state: z.literal('error'), message: z.string().max(300) }),
]);
export type SubtitleStatus = z.infer<typeof subtitleStatusSchema>;

/** State of the speech model files on disk (Settings tab). Nothing here is stored. */
export const subtitleModelInfoSchema = z.object({
  state: z.enum(['missing', 'downloading', 'ready', 'error']),
  installed: z.boolean(),
  /** Installed size, or the expected total when not installed. */
  sizeBytes: z.number().int().min(0),
  modelName: z.string().max(100),
  revision: z.string().max(100),
  /** Folder under userData, shown as text only. */
  folder: z.string().max(1000),
  downloadedBytes: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
  percent: z.number().min(0).max(100),
  currentFile: z.string().max(200),
  message: z.string().max(300).optional(),
});
export type SubtitleModelInfo = z.infer<typeof subtitleModelInfoSchema>;

/** Models the user can choose (ADR-0016). Ids are fixed in code; the page never sends a path or URL. */
export const SUBTITLE_MODEL_IDS = ['parakeet-110m'] as const;
export const subtitleModelIdSchema = z.enum(SUBTITLE_MODEL_IDS);
export type SubtitleModelId = z.infer<typeof subtitleModelIdSchema>;
export const DEFAULT_SUBTITLE_MODEL: SubtitleModelId = 'parakeet-110m';

/** One model: its description plus the state of its files. */
export const subtitleModelEntrySchema = subtitleModelInfoSchema.extend({
  id: subtitleModelIdSchema,
  label: z.string().max(100),
  description: z.string().max(300),
  downloadMb: z.number().int().min(0),
  approxExtraMemoryMb: z.number().int().min(0),
});
export type SubtitleModelEntry = z.infer<typeof subtitleModelEntrySchema>;

export const subtitleModelsStateSchema = z.object({
  /** Applies the next time subtitles start. */
  selected: subtitleModelIdSchema,
  models: z.array(subtitleModelEntrySchema).max(10),
});
export type SubtitleModelsState = z.infer<typeof subtitleModelsStateSchema>;

/** The `window.hostbridge.subtitles` bridge. The audio port stays inside the preload. */
export interface SubtitlesApi extends SubtitleCloudApi {
  /**
   * Downloads the selected model (and the voice activity model) if needed, starts the engine.
   * Progress arrives through onStatus.
   */
  start(): Promise<void>;
  /** Stops the engine and frees its memory. */
  stop(): Promise<void>;
  getStatus(): Promise<SubtitleStatus>;
  onStatus(listener: (status: SubtitleStatus) => void): () => void;
  /** 16 kHz mono chunk (up to 1 s). Ignored while the engine is not on. */
  pushPcm(sourceId: string, pcm: Int16Array): void;
  /** One final line per spoken phrase (never partial). */
  onText(listener: (text: SubtitleText) => void): () => void;
  /** Speech started or ended for a source (a lightweight 'listening' signal). */
  onListening(listener: (event: SubtitleListening) => void): () => void;
  /** The user's own terms (hotwords and spelling). */
  getTerms(): Promise<string[]>;
  /** Saves the terms; they apply to the next phrase, no restart. */
  setTerms(terms: string[]): Promise<void>;
  /** All models and the selected one. Does not start recognition. */
  listModels(): Promise<SubtitleModelsState>;
  /** Saves the choice; takes effect when subtitles next start. Rejects unknown ids. */
  selectModel(id: SubtitleModelId): Promise<void>;
  /** Starts or resumes the pinned, SHA-256-checked download. No-op if ready; rejects if one is running. */
  downloadModel(id: SubtitleModelId): Promise<void>;
  cancelDownload(): Promise<void>;
  /** Deletes that model's folder. Rejects while the model is in use or any download is active. */
  removeModel(id: SubtitleModelId): Promise<void>;
  /** Live state of all models, at most about 5 events per second. */
  onModelInfo(listener: (state: SubtitleModelsState) => void): () => void;
}
