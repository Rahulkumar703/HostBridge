import { z } from 'zod';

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
});
export type SubtitleText = z.infer<typeof subtitleTextSchema>;

export const subtitleStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('off') }),
  z.object({ state: z.literal('downloading'), percent: z.number().min(0).max(100) }),
  z.object({ state: z.literal('loading') }),
  z.object({ state: z.literal('on') }),
  z.object({ state: z.literal('error'), message: z.string().max(300) }),
]);
export type SubtitleStatus = z.infer<typeof subtitleStatusSchema>;

/** The `window.hostbridge.subtitles` bridge. The audio port stays inside the preload. */
export interface SubtitlesApi {
  /** Downloads the model if needed, starts the engine. Progress arrives through onStatus. */
  start(): Promise<void>;
  /** Stops the engine and frees its memory. */
  stop(): Promise<void>;
  getStatus(): Promise<SubtitleStatus>;
  onStatus(listener: (status: SubtitleStatus) => void): () => void;
  /** 16 kHz mono chunk (up to 1 s). Ignored while the engine is not on. */
  pushPcm(sourceId: string, pcm: Int16Array): void;
  onText(listener: (text: SubtitleText) => void): () => void;
}
