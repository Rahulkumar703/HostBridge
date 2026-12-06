// The cloud engine (ADR-0018): one AssemblyAI streaming session per speaking source, opened on
// first speech and closed after a quiet spell, because billing counts open-session time.
// Runs in the subtitle utility process. No Electron imports; the WebSocket and the token source
// are injected so tests use fakes. Raw API keys never reach this file: main hands over temporary
// tokens only.
import {
  SUBTITLE_MAX_STREAMS,
  SUBTITLE_MAX_TEXT,
  SUBTITLE_SAMPLE_RATE,
  subtitlePcmMessageSchema,
  type SubtitleListening,
  type SubtitleText,
} from '@hostbridge/shared';
import { classifyCloudError, type CloudFailure } from './cloud-errors';

/** The part of the standard WebSocket the engine uses. */
export interface CloudSocket {
  send(data: string | Int16Array): void;
  close(code?: number): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: (() => void) | null;
}

/** A temporary token and the key it came from; null = no usable key; 'later' = try again soon. */
export type TokenResult = { token: string; keyId: string } | null | 'later';

export interface CloudEngineOptions {
  connect: (url: string) => CloudSocket;
  getToken: () => Promise<TokenResult>;
  emit: (text: SubtitleText) => void;
  onListening?: (event: SubtitleListening) => void;
  onUsage: (keyId: string, audioSeconds: number, billedSeconds: number) => void;
  onFailure: (keyId: string, failure: CloudFailure) => void;
  /** No key is usable: the caller should switch to the local engine. Called once. */
  onUnavailable: () => void;
  onDiag?: (message: string) => void;
  model: string;
  languages: readonly string[];
  now?: () => number;
  /** Close a session after this long without speech (ms). */
  idleMs?: number;
}

export const CLOUD_ENDPOINT = 'wss://streaming.assemblyai.com/v3/ws';
const LOUD_RMS = 300; // of 32768; room noise stays below
const PREROLL_CHUNKS = 3;
const MIN_SEND_SAMPLES = 1600; // 100 ms; the service accepts 50 to 1000 ms
const MAX_SEND_SAMPLES = 8000; // 500 ms
const MAX_OPENS_PER_MINUTE = 4; // a free account allows 5 new sessions per minute
const LATER_MS = 3000;
const SPEAKING_HOLD_MS = 900;

export function buildCloudUrl(token: string, model: string, languages: readonly string[]): string {
  const params = new URLSearchParams({
    sample_rate: String(SUBTITLE_SAMPLE_RATE),
    speech_model: model,
    token,
  });
  if (languages.length > 0) params.set('language_codes', JSON.stringify(languages));
  return `${CLOUD_ENDPOINT}?${params.toString()}`;
}

/** A turn whose words AssemblyAI itself is unsure of (usually a very faint voice or noise). */
const MIN_MEAN_CONFIDENCE = 0.45;

/**
 * Only English and Hindi are wanted. Forcing `language_codes` made English come out in Devanagari
 * (live test 2026-12-06), so the model stays free and text in other scripts (Japanese, Korean,
 * Arabic, Cyrillic, ...) is dropped here. Such text appears for faint voices and noise.
 */
export function isWantedText(text: string, words?: unknown): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return false;
  const wanted = letters.filter((c) => /[A-Za-zÀ-ɏऀ-ॿ]/.test(c)).length;
  if (wanted / letters.length < 0.8) return false;
  if (Array.isArray(words) && words.length > 0) {
    const conf = words
      .map((w) => (w as { confidence?: unknown } | null)?.confidence)
      .filter((c): c is number => typeof c === 'number');
    if (conf.length > 0 && conf.reduce((a, b) => a + b, 0) / conf.length < MIN_MEAN_CONFIDENCE) {
      return false;
    }
  }
  return true;
}

export function rms(pcm: Int16Array): number {
  if (pcm.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) sum += (pcm[i] ?? 0) * (pcm[i] ?? 0);
  return Math.sqrt(sum / pcm.length);
}

interface Source {
  id: string;
  state: 'closed' | 'opening' | 'open';
  ws: CloudSocket | null;
  keyId: string | null;
  gen: number;
  preroll: Int16Array[];
  pending: Int16Array;
  lastLoudAt: number;
  speaking: boolean;
  openedAt: number;
  samplesSent: number;
  lastError: string | null;
  terminated: boolean;
  usageDone: boolean;
  retryAt: number;
  seq: number;
}

export class CloudEngine {
  private readonly sources = new Map<string, Source>();
  private readonly opens: number[] = [];
  private readonly now: () => number;
  private readonly idleMs: number;
  private disposed = false;
  private unavailable = false;

  constructor(private readonly options: CloudEngineOptions) {
    this.now = options.now ?? Date.now;
    this.idleMs = options.idleMs ?? 20_000;
  }

  get activeStreams(): number {
    return this.sources.size;
  }

  /** Same contract as SubtitleEngine.push: false if the message was refused. */
  push(message: unknown): boolean {
    if (this.disposed || this.unavailable) return false;
    const parsed = subtitlePcmMessageSchema.safeParse(message);
    if (!parsed.success) return false;
    const { sourceId, pcm } = parsed.data;
    let src = this.sources.get(sourceId);
    if (!src) {
      if (this.sources.size >= SUBTITLE_MAX_STREAMS) return false;
      src = {
        id: sourceId,
        state: 'closed',
        ws: null,
        keyId: null,
        gen: 0,
        preroll: [],
        pending: new Int16Array(0),
        lastLoudAt: 0,
        speaking: false,
        openedAt: 0,
        samplesSent: 0,
        lastError: null,
        terminated: false,
        usageDone: false,
        retryAt: 0,
        seq: 0,
      };
      this.sources.set(sourceId, src);
    }
    const t = this.now();
    const loud = rms(pcm) >= LOUD_RMS;
    if (loud) {
      src.lastLoudAt = t;
      if (!src.speaking) {
        src.speaking = true;
        this.options.onListening?.({ type: 'listening', sourceId, speaking: true });
      }
      if (src.state === 'closed') void this.open(src);
    } else if (src.speaking && t - src.lastLoudAt > SPEAKING_HOLD_MS) {
      this.stopSpeaking(src);
    }

    if (src.state === 'open') {
      this.send(src, pcm);
      if (t - src.lastLoudAt > this.idleMs) this.finish(src);
    } else if (src.state === 'opening') {
      src.preroll.push(pcm);
      while (src.preroll.length > PREROLL_CHUNKS) src.preroll.shift();
    } else if (loud === false) {
      src.preroll.push(pcm); // quiet lead-in kept for the next opening
      while (src.preroll.length > PREROLL_CHUNKS) src.preroll.shift();
    }
    return true;
  }

  private stopSpeaking(src: Source): void {
    if (!src.speaking) return;
    src.speaking = false;
    this.options.onListening?.({ type: 'listening', sourceId: src.id, speaking: false });
  }

  private send(src: Source, pcm: Int16Array): void {
    if (!src.ws) return;
    const joined = new Int16Array(src.pending.length + pcm.length);
    joined.set(src.pending, 0);
    joined.set(pcm, src.pending.length);
    let offset = 0;
    while (joined.length - offset >= MIN_SEND_SAMPLES) {
      const n = Math.min(MAX_SEND_SAMPLES, joined.length - offset);
      src.ws.send(joined.slice(offset, offset + n));
      src.samplesSent += n;
      offset += n;
    }
    src.pending = joined.slice(offset);
  }

  private async open(src: Source): Promise<void> {
    const t = this.now();
    if (t < src.retryAt) return;
    while (this.opens.length > 0 && t - (this.opens[0] ?? 0) > 60_000) this.opens.shift();
    if (this.opens.length >= MAX_OPENS_PER_MINUTE) {
      src.retryAt = (this.opens[0] ?? t) + 60_000;
      return;
    }
    this.opens.push(t);
    src.state = 'opening';
    src.terminated = false;
    src.usageDone = false;
    src.lastError = null;
    const gen = ++src.gen;
    let result: TokenResult;
    try {
      result = await this.options.getToken();
    } catch {
      result = 'later';
    }
    if (this.disposed || src.gen !== gen) return;
    if (result === null) {
      src.state = 'closed';
      this.markUnavailable();
      return;
    }
    if (result === 'later') {
      src.state = 'closed';
      src.retryAt = this.now() + LATER_MS;
      return;
    }
    let ws: CloudSocket;
    try {
      ws = this.options.connect(
        buildCloudUrl(result.token, this.options.model, this.options.languages),
      );
    } catch {
      src.state = 'closed';
      src.retryAt = this.now() + LATER_MS;
      return;
    }
    src.ws = ws;
    src.keyId = result.keyId;
    ws.onmessage = (event) => {
      if (src.ws === ws) this.onMessage(src, event.data);
    };
    ws.onerror = () => undefined; // onclose follows and decides
    ws.onclose = (event) => {
      if (src.ws === ws) this.onClose(src, event.code);
    };
  }

  private onMessage(src: Source, data: unknown): void {
    if (typeof data !== 'string') return;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return;
    }
    if (typeof m['error'] === 'string') {
      src.lastError = m['error'];
      return;
    }
    // The live service sends Turn messages without a `type` field (checked 2026-12-06).
    const kind = m['type'] ?? (typeof m['end_of_turn'] === 'boolean' ? 'Turn' : undefined);
    switch (kind) {
      case 'Begin': {
        src.state = 'open';
        src.openedAt = this.now();
        src.samplesSent = 0;
        src.pending = new Int16Array(0);
        const queued = src.preroll;
        src.preroll = [];
        for (const chunk of queued) this.send(src, chunk);
        return;
      }
      case 'Turn': {
        if (m['end_of_turn'] !== true) return;
        this.stopSpeaking(src);
        const text = (typeof m['transcript'] === 'string' ? m['transcript'].trim() : '').slice(
          0,
          SUBTITLE_MAX_TEXT,
        );
        if (!text || !isWantedText(text, m['words'])) return;
        this.options.emit({ sourceId: src.id, seq: src.seq++, text, final: true });
        return;
      }
      case 'Termination': {
        const audio = Number(m['audio_duration_seconds']);
        const billed = Number(m['session_duration_seconds']);
        this.reportUsage(
          src,
          Number.isFinite(audio) ? audio : src.samplesSent / SUBTITLE_SAMPLE_RATE,
          Number.isFinite(billed) ? billed : this.billedEstimate(src),
        );
        return;
      }
      default:
    }
  }

  private billedEstimate(src: Source): number {
    return src.openedAt > 0 ? Math.max(0, (this.now() - src.openedAt) / 1000) : 0;
  }

  private reportUsage(src: Source, audio: number, billed: number): void {
    if (src.usageDone || !src.keyId) return;
    src.usageDone = true;
    this.options.onUsage(src.keyId, audio, billed);
  }

  /** Quiet for too long: ask the server to end the session (this stops billing). */
  private finish(src: Source): void {
    if (!src.ws || src.terminated) return;
    src.terminated = true;
    this.stopSpeaking(src);
    try {
      src.ws.send(JSON.stringify({ type: 'Terminate' }));
    } catch {
      // the close handler will follow
    }
    const ws = src.ws;
    setTimeout(() => {
      if (src.ws === ws) ws.close(1000);
    }, 3000).unref?.();
  }

  private onClose(src: Source, code: number): void {
    const key = src.keyId;
    this.reportUsage(src, src.samplesSent / SUBTITLE_SAMPLE_RATE, this.billedEstimate(src));
    src.ws = null;
    src.state = 'closed';
    src.pending = new Int16Array(0);
    this.stopSpeaking(src);
    if (this.disposed || src.terminated) return;
    const failure = classifyCloudError(src.lastError ?? '', code);
    this.options.onDiag?.(`cloud session closed (${code}) ${failure}`);
    if (key && (failure === 'exhausted' || failure === 'invalid' || failure === 'rate')) {
      this.options.onFailure(key, failure);
    }
    const recentlySpoke = this.now() - src.lastLoudAt < 5000;
    if (failure === 'rate') src.retryAt = this.now() + 61_000;
    else if (failure === 'other' || failure === 'token') src.retryAt = this.now() + LATER_MS;
    if (recentlySpoke && failure !== 'rate') void this.open(src);
  }

  private markUnavailable(): void {
    if (this.unavailable) return;
    this.unavailable = true;
    this.options.onUnavailable();
  }

  dispose(): void {
    this.disposed = true;
    for (const src of this.sources.values()) {
      this.reportUsage(src, src.samplesSent / SUBTITLE_SAMPLE_RATE, this.billedEstimate(src));
      const ws = src.ws;
      src.ws = null;
      if (ws) {
        try {
          ws.send(JSON.stringify({ type: 'Terminate' }));
          ws.close(1000);
        } catch {
          // already closed
        }
      }
    }
    this.sources.clear();
  }
}
