import { log } from '../log';
import workletUrl from './pcmWorklet.js?url';

interface Running {
  trackId: string;
  source: MediaStreamAudioSourceNode;
  node: AudioWorkletNode;
}

/**
 * Turns remote audio tracks into 16 kHz mono 16-bit chunks of 100 ms and hands them to `push`.
 * It only listens to the tracks (the audio elements keep playing them); nothing is heard twice.
 * The context is created on the first stream and closed when the last one stops.
 */
export class AudioFeeder {
  private context: AudioContext | null = null;
  private loading: Promise<AudioContext> | null = null;
  private running = new Map<string, Running>();
  private generation = 0;
  /** Raised by every close, so a context that was still loading is closed too. */
  private closes = 0;

  constructor(private readonly push: (sourceId: string, pcm: Int16Array) => void) {}

  private async ensureContext(): Promise<AudioContext> {
    if (this.context) return this.context;
    this.loading ??= (async () => {
      // A 16 kHz context makes the browser resample for us.
      const closes = this.closes;
      const context = new AudioContext({ sampleRate: 16000 });
      await context.audioWorklet.addModule(workletUrl);
      if (closes !== this.closes) {
        void context.close().catch(() => undefined);
        throw new Error('closed while loading');
      }
      this.context = context;
      return context;
    })();
    return this.loading;
  }

  /** Makes the running streams equal `wanted` (sourceId to track). */
  async sync(wanted: ReadonlyMap<string, MediaStreamTrack>): Promise<void> {
    const generation = ++this.generation;
    for (const [sourceId, entry] of this.running) {
      if (wanted.get(sourceId)?.id !== entry.trackId) this.stopOne(sourceId);
    }
    if (wanted.size === 0) {
      this.close();
      return;
    }
    let context: AudioContext;
    try {
      context = await this.ensureContext();
    } catch {
      if (generation === this.generation) this.loading = null;
      return;
    }
    if (generation !== this.generation) return; // a newer sync took over
    if (context.state !== 'running') {
      // Sleep, lock or autoplay rules can leave the context suspended: no audio would flow.
      await context.resume().catch(() => log.debug('subtitles', 'audio context resume failed'));
      if (generation !== this.generation) return;
    }
    for (const [sourceId, track] of wanted) {
      if (this.running.has(sourceId)) continue;
      const source = context.createMediaStreamSource(new MediaStream([track]));
      const node = new AudioWorkletNode(context, 'pcm-chunker', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });
      // Diagnostics (no audio, no names): the kind of source and its loudness once per ~5 s, so a
      // silent track can be told apart from a track that never reached the engine.
      const kind = sourceId.split(':')[0] ?? 'unknown';
      let chunks = 0;
      let peak = 0;
      log.debug('subtitles', 'stream started', { kind, trackState: track.readyState });
      node.port.onmessage = (message: MessageEvent<ArrayBuffer>) => {
        const pcm = new Int16Array(message.data);
        for (const value of pcm) peak = Math.max(peak, Math.abs(value));
        chunks += 1;
        if (chunks === 1 || chunks % 50 === 0) {
          log.debug('subtitles', 'stream level', { kind, chunks, peak });
          peak = 0;
        }
        this.push(sourceId, pcm);
      };
      source.connect(node);
      // The processor writes silence; the connection only keeps the node running.
      node.connect(context.destination);
      this.running.set(sourceId, { trackId: track.id, source, node });
    }
  }

  private stopOne(sourceId: string): void {
    const entry = this.running.get(sourceId);
    if (!entry) return;
    entry.node.port.onmessage = null;
    entry.source.disconnect();
    entry.node.disconnect();
    this.running.delete(sourceId);
  }

  /** Stops everything and frees the audio context. */
  close(): void {
    this.generation += 1;
    this.closes += 1;
    for (const sourceId of [...this.running.keys()]) this.stopOne(sourceId);
    const context = this.context;
    this.context = null;
    this.loading = null;
    if (context) void context.close().catch(() => undefined);
  }
}
