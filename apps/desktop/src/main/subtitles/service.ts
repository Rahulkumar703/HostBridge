import type { MessagePortMain } from 'electron';
import { subtitleStatusSchema, type SubtitleStatus } from '@hostbridge/shared';
import type { ModelManager } from './model-manager';

/** The part of Electron's UtilityProcess the service uses. */
export interface WorkerHandle {
  postMessage(message: unknown, transfer?: MessagePortMain[]): void;
  on(event: 'message', listener: (message: unknown) => void): unknown;
  on(event: 'exit', listener: (code: number) => void): unknown;
  kill(): boolean;
}

export interface SubtitleServiceOptions {
  models: ModelManager;
  /** Starts the utility process. */
  fork: () => WorkerHandle;
  onStatus: (status: SubtitleStatus) => void;
  log?: (message: string, data?: Record<string, string | number>) => void;
  /** Stop the engine after the window was hidden this long (ms). Default 2 minutes. */
  hiddenStopMs?: number;
}

export interface SubtitleService {
  /** Gives the service the main end of the audio port (from the preload). */
  attachPort(port: MessagePortMain): void;
  start(): Promise<void>;
  stop(): void;
  status(): SubtitleStatus;
  setWindowVisible(visible: boolean): void;
}

/** Lifecycle of the engine: model check and download, worker start, stop. Started lazily. */
export function createSubtitleService(options: SubtitleServiceOptions): SubtitleService {
  const hiddenStopMs = options.hiddenStopMs ?? 120_000;
  let status: SubtitleStatus = { state: 'off' };
  let worker: WorkerHandle | null = null;
  let port: MessagePortMain | null = null;
  let abort: AbortController | null = null;
  let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped by every start and stop, so a late result of an old start is ignored. */
  let generation = 0;

  const setStatus = (next: SubtitleStatus): void => {
    status = subtitleStatusSchema.parse(next);
    options.onStatus(status);
  };

  function teardown(): void {
    abort?.abort();
    abort = null;
    worker?.kill();
    worker = null;
    try {
      port?.close();
    } catch {
      // already closed
    }
    port = null;
  }

  function stop(): void {
    generation++;
    clearTimeout(hiddenTimer);
    teardown();
    if (status.state !== 'off') setStatus({ state: 'off' });
  }

  async function start(): Promise<void> {
    if (status.state !== 'off' && status.state !== 'error') return;
    const mine = ++generation;
    const alive = (): boolean => mine === generation;
    abort = new AbortController();
    try {
      setStatus({ state: 'downloading', percent: 0 });
      await options.models.ensure((percent) => {
        if (alive()) setStatus({ state: 'downloading', percent });
      }, abort.signal);
      if (!alive()) return;
      if (!port) throw new Error('Audio port missing');
      setStatus({ state: 'loading' });
      const child = options.fork();
      worker = child;
      child.on('exit', (code) => {
        if (worker !== child) return;
        worker = null;
        options.log?.('subtitle worker exited', { code });
        generation++;
        teardown();
        setStatus({
          state: 'error',
          message: 'The subtitle engine stopped. Turn subtitles on again.',
        });
      });
      child.on('message', (message) => {
        if (worker !== child || !alive()) return;
        const m = message as { type?: unknown; message?: unknown };
        if (m.type === 'ready') setStatus({ state: 'on' });
        else if (m.type === 'error') {
          options.log?.('subtitle worker error', { message: String(m.message).slice(0, 200) });
          stop();
          setStatus({ state: 'error', message: 'The subtitle engine could not start.' });
        }
      });
      const { models } = options;
      child.postMessage(
        {
          type: 'init',
          encoder: models.pathOf(ENCODER),
          decoder: models.pathOf(DECODER),
          joiner: models.pathOf(JOINER),
          tokens: models.pathOf(TOKENS),
        },
        [port],
      );
    } catch (error) {
      if (!alive()) return;
      options.log?.('subtitle start failed', { error: String(error).slice(0, 200) });
      teardown();
      setStatus({
        state: 'error',
        message:
          error instanceof Error && error.message.includes('integrity')
            ? 'The speech model download was damaged. Try again.'
            : 'Could not get the speech model. Check the internet connection and try again.',
      });
    }
  }

  return {
    attachPort(next) {
      try {
        port?.close();
      } catch {
        // already closed
      }
      port = next;
    },
    start,
    stop,
    status: () => status,
    setWindowVisible(visible) {
      clearTimeout(hiddenTimer);
      if (!visible && status.state !== 'off') hiddenTimer = setTimeout(stop, hiddenStopMs);
    },
  };
}

const ENCODER = 'encoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx';
const DECODER = 'decoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx';
const JOINER = 'joiner-epoch-99-avg-1-chunk-16-left-128.int8.onnx';
const TOKENS = 'tokens.txt';
