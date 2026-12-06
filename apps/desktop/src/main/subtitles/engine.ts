import {
  SUBTITLE_MAX_TEXT,
  SUBTITLE_SAMPLE_RATE,
  subtitlePcmMessageSchema,
  type SubtitleListening,
  type SubtitleText,
} from '@hostbridge/shared';
import { StreamPool } from './stream-pool';
import { TRAILING_SILENCE_S, VAD_WINDOW_SAMPLES } from './recognizer-config';

/** Audio faster than this multiple of real time is dropped. */
const MAX_RATE = 3;
/** Burst allowance in audio ms: a source may catch up after a stall (3 to 5 s). */
const MAX_BURST_MS = 4000;
/** Phrases waiting for the decoder (the running one not counted). The oldest is dropped beyond this. */
export const MAX_QUEUED_SEGMENTS = 3;
/** A diagnostic is reported for the first drop and then every this many. */
const DIAG_EVERY = 20;

/** The part of sherpa-onnx's Vad (Silero) the engine uses. */
export interface VadLike {
  /** Exactly VAD_WINDOW_SAMPLES samples. */
  acceptWaveform(samples: Float32Array): void;
  isDetected(): boolean;
  isEmpty(): boolean;
  /** Pass false: Electron forbids the external buffers the addon returns by default. */
  front(enableExternalBuffer: boolean): { start: number; samples: Float32Array };
  pop(): void;
}

/** The part of sherpa-onnx's OfflineRecognizer the engine uses. */
export interface OfflineStreamLike {
  acceptWaveform(input: { samples: Float32Array; sampleRate: number }): void;
}
export interface OfflineRecognizerLike<S extends OfflineStreamLike = OfflineStreamLike> {
  /** `hotwords` is 'A/B/C'; omitted when there are none. */
  createStream(hotwords?: string): S;
  decodeAsync(stream: S): Promise<{ text: string }>;
}

export type DiagKind = 'rate-drop' | 'queue-drop' | 'stream-cap' | 'decode-error';

/** The model prints with or without capitals. Tidy spaces, a capital "I", first letter up. */
export function normalizeText(raw: string): string {
  let text = raw.trim().replace(/\s+/g, ' ');
  if (!text) return '';
  // All capitals (some models): lower-case them. Mixed case (Parakeet): keep the model's casing.
  if (!/[a-z]/.test(text)) text = text.toLowerCase();
  const withI = text.replace(/\bi\b/g, 'I').replace(/\bi'(m|ll|ve|d)\b/g, "I'$1");
  return withI.charAt(0).toUpperCase() + withI.slice(1);
}

/** Removes hotwords that would break the 'A/B/C' list and joins them. */
export function joinHotwords(hotwords: readonly string[]): string {
  return hotwords
    .map((h) => h.trim())
    .filter((h) => h !== '' && !/[/\n\r]/.test(h))
    .join('/');
}

interface Source {
  vad: VadLike;
  /** Samples not yet given to the VAD (less than one window). */
  rest: Float32Array;
  speaking: boolean;
  /** Phrases of this source queued or being decoded. */
  inflight: number;
}

interface Job {
  sourceId: string;
  source: Source;
  samples: Float32Array;
}

export interface EngineOptions {
  recognizer: OfflineRecognizerLike;
  /** Makes the VAD of one new source. */
  createVad: () => VadLike;
  emit: (text: SubtitleText) => void;
  /** Speech started or ended for a source (changes only). */
  onListening?: (event: SubtitleListening) => void;
  /** First and every 20th drop or refusal of each kind, with the running count. */
  onDiag?: (kind: DiagKind, count: number, detail?: string) => void;
  /** Hotword phrases, joined with '/' for each phrase's stream. */
  hotwords?: readonly string[];
  /** Spelling fixes, applied after normalizeText. */
  corrector?: { correct(text: string): string };
  maxStreams?: number;
  now?: () => number;
}

/**
 * One VAD per source (at most 3). Each speech phrase the VAD closes is decoded by the shared
 * offline recognizer, one at a time through a short queue, and emitted as one final line.
 */
export class SubtitleEngine {
  private readonly pool: StreamPool<Source>;
  private readonly seq = new Map<string, number>();
  private readonly credit = new Map<string, { ms: number; at: number }>();
  private readonly counts: Record<DiagKind, number> = {
    'rate-drop': 0,
    'queue-drop': 0,
    'stream-cap': 0,
    'decode-error': 0,
  };
  private readonly queue: Job[] = [];
  private running = false;
  private disposed = false;
  private hotwords: string;
  private corrector: { correct(text: string): string } | undefined;
  private readonly now: () => number;

  constructor(private readonly options: EngineOptions) {
    this.hotwords = joinHotwords(options.hotwords ?? []);
    this.corrector = options.corrector;
    this.now = options.now ?? Date.now;
    this.pool = new StreamPool<Source>(
      () => ({
        vad: options.createVad(),
        rest: new Float32Array(0),
        speaking: false,
        inflight: 0,
      }),
      () => undefined, // the native VAD is freed when it is no longer referenced
      options.maxStreams,
      (sourceId) => this.credit.delete(sourceId),
    );
  }

  get activeStreams(): number {
    return this.pool.size;
  }

  /** Counts of drops and refusals so far. */
  get diagnostics(): Readonly<Record<DiagKind, number>> {
    return this.counts;
  }

  /** New terms apply to the next phrase. */
  setTerms(hotwords: readonly string[], corrector?: { correct(text: string): string }): void {
    this.hotwords = joinHotwords(hotwords);
    this.corrector = corrector;
  }

  /** Validates and feeds one chunk. Returns false if it was refused (bad input, rate, stream cap). */
  push(message: unknown): boolean {
    if (this.disposed) return false;
    const parsed = subtitlePcmMessageSchema.safeParse(message);
    if (!parsed.success) return false;
    const { sourceId, pcm } = parsed.data;
    if (!this.withinRate(sourceId, (pcm.length / SUBTITLE_SAMPLE_RATE) * 1000)) {
      this.diag('rate-drop', sourceId);
      return false;
    }
    const source = this.pool.acquire(sourceId);
    if (!source) {
      this.diag('stream-cap', sourceId);
      return false;
    }

    const input = new Float32Array(source.rest.length + pcm.length);
    input.set(source.rest, 0);
    for (let i = 0; i < pcm.length; i++) input[source.rest.length + i] = (pcm[i] ?? 0) / 32768;
    let offset = 0;
    while (input.length - offset >= VAD_WINDOW_SAMPLES) {
      source.vad.acceptWaveform(input.subarray(offset, offset + VAD_WINDOW_SAMPLES));
      offset += VAD_WINDOW_SAMPLES;
    }
    source.rest = input.slice(offset);

    while (!source.vad.isEmpty()) {
      const segment = source.vad.front(false);
      source.vad.pop();
      this.enqueue(sourceId, source, segment.samples);
    }
    const speaking = source.vad.isDetected();
    if (speaking !== source.speaking) {
      source.speaking = speaking;
      this.options.onListening?.({ type: 'listening', sourceId, speaking });
    }
    this.markIdle(sourceId, source);
    return true;
  }

  /** A source that is silent and has nothing queued holds no phrase, so its slot may be reused. */
  private markIdle(sourceId: string, source: Source): void {
    this.pool.markEndpoint(sourceId, !source.speaking && source.inflight === 0);
  }

  private enqueue(sourceId: string, source: Source, speech: Float32Array): void {
    const pad = Math.round(TRAILING_SILENCE_S * SUBTITLE_SAMPLE_RATE);
    const samples = new Float32Array(speech.length + pad);
    samples.set(speech, 0);
    source.inflight++;
    this.queue.push({ sourceId, source, samples });
    while (this.queue.length > MAX_QUEUED_SEGMENTS) {
      const dropped = this.queue.shift();
      if (dropped) {
        dropped.source.inflight--;
        this.diag('queue-drop', dropped.sourceId);
      }
    }
    this.pump();
  }

  /** One decode at a time; decodeAsync runs natively, so audio keeps arriving meanwhile. */
  private pump(): void {
    if (this.running || this.disposed) return;
    const job = this.queue.shift();
    if (!job) return;
    this.running = true;
    void this.decode(job).finally(() => {
      this.running = false;
      job.source.inflight--;
      this.markIdle(job.sourceId, job.source);
      this.pump();
    });
  }

  private async decode(job: Job): Promise<void> {
    try {
      const stream = this.options.recognizer.createStream(this.hotwords || undefined);
      stream.acceptWaveform({ samples: job.samples, sampleRate: SUBTITLE_SAMPLE_RATE });
      const result = await this.options.recognizer.decodeAsync(stream);
      if (this.disposed) return;
      let text = normalizeText(result.text);
      if (text && this.corrector) text = this.corrector.correct(text);
      text = text.slice(0, SUBTITLE_MAX_TEXT);
      if (!text) return;
      const seq = this.seq.get(job.sourceId) ?? 0;
      this.seq.set(job.sourceId, seq + 1);
      this.options.emit({ sourceId: job.sourceId, seq, text, final: true });
    } catch (error) {
      this.diag('decode-error', job.sourceId, String(error).slice(0, 120));
    }
  }

  private diag(kind: DiagKind, detail: string, extra?: string): void {
    const count = ++this.counts[kind];
    if (count === 1 || count % DIAG_EVERY === 0) {
      this.options.onDiag?.(kind, count, extra ?? detail);
    }
  }

  /** Token bucket: a source may send at most MAX_RATE x real time, plus a 4 s burst. */
  private withinRate(sourceId: string, chunkMs: number): boolean {
    const t = this.now();
    const c = this.credit.get(sourceId) ?? { ms: MAX_BURST_MS, at: t };
    c.ms = Math.min(MAX_BURST_MS, c.ms + Math.max(0, t - c.at) * MAX_RATE);
    c.at = t;
    this.credit.set(sourceId, c);
    if (c.ms < chunkMs) return false;
    c.ms -= chunkMs;
    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.queue.length = 0;
    this.pool.clear();
    this.seq.clear();
    this.credit.clear();
  }
}
