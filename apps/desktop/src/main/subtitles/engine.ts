import {
  SUBTITLE_SAMPLE_RATE,
  subtitlePcmMessageSchema,
  type SubtitleText,
} from '@hostbridge/shared';
import { StreamPool } from './stream-pool';

/** Audio faster than this multiple of real time is dropped; burst allowance in audio ms. */
const MAX_RATE = 3;
const MAX_BURST_MS = 1000;

/** The part of sherpa-onnx's OnlineRecognizer / OnlineStream the engine uses. */
export interface RecognizerStreamLike {
  acceptWaveform(input: { samples: Float32Array; sampleRate: number }): void;
}
export interface RecognizerLike<S extends RecognizerStreamLike> {
  createStream(): S;
  isReady(stream: S): boolean;
  decode(stream: S): void;
  isEndpoint(stream: S): boolean;
  reset(stream: S): void;
  getResult(stream: S): { text: string };
}

/** The model prints capitals. Make it read like a sentence: lower case, capital "I", first letter up. */
export function normalizeText(raw: string): string {
  const text = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!text) return '';
  const withI = text.replace(/\bi\b/g, 'I').replace(/\bi'(m|ll|ve|d)\b/g, "I'$1");
  return withI.charAt(0).toUpperCase() + withI.slice(1);
}

/**
 * One recognizer, one stream per source (at most 3). Feed 16 kHz mono Int16 chunks; get partial
 * text while a sentence goes on and a final line at each endpoint.
 */
export class SubtitleEngine<S extends RecognizerStreamLike> {
  private readonly pool: StreamPool<S>;
  private readonly seq = new Map<string, number>();
  private readonly last = new Map<string, string>();
  private readonly credit = new Map<string, { ms: number; at: number }>();

  constructor(
    private readonly recognizer: RecognizerLike<S>,
    private readonly emit: (text: SubtitleText) => void,
    maxStreams?: number,
    private readonly now: () => number = Date.now,
  ) {
    this.pool = new StreamPool(
      () => recognizer.createStream(),
      () => undefined, // the native stream is freed when it is no longer referenced
      maxStreams,
      (sourceId) => {
        this.seq.delete(sourceId);
        this.last.delete(sourceId);
        this.credit.delete(sourceId);
      },
    );
  }

  get activeStreams(): number {
    return this.pool.size;
  }

  /** Validates and decodes one chunk. Returns false if it was refused (bad input or stream cap). */
  push(message: unknown): boolean {
    const parsed = subtitlePcmMessageSchema.safeParse(message);
    if (!parsed.success) return false;
    const { sourceId, pcm } = parsed.data;
    if (!this.withinRate(sourceId, (pcm.length / SUBTITLE_SAMPLE_RATE) * 1000)) return false;
    const stream = this.pool.acquire(sourceId);
    if (!stream) return false;

    const samples = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) samples[i] = (pcm[i] ?? 0) / 32768;
    stream.acceptWaveform({ samples, sampleRate: SUBTITLE_SAMPLE_RATE });
    while (this.recognizer.isReady(stream)) this.recognizer.decode(stream);

    const text = normalizeText(this.recognizer.getResult(stream).text);
    const seq = this.seq.get(sourceId) ?? 0;
    if (this.recognizer.isEndpoint(stream)) {
      if (text) this.emit({ sourceId, seq, text, final: true });
      this.recognizer.reset(stream);
      if (text) this.seq.set(sourceId, seq + 1);
      this.last.delete(sourceId);
      this.pool.markEndpoint(sourceId, true);
    } else {
      if (text && text !== this.last.get(sourceId)) {
        this.last.set(sourceId, text);
        this.emit({ sourceId, seq, text, final: false });
      }
      // A source that has said nothing yet holds no sentence, so its slot may be reused.
      this.pool.markEndpoint(sourceId, text === '');
    }
    return true;
  }

  /** Token bucket: a source may send at most MAX_RATE x real time (plus a 1 s burst). */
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
    this.pool.clear();
    this.seq.clear();
    this.last.clear();
    this.credit.clear();
  }
}
