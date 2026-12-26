import type { MessagePortMain } from 'electron';
import {
  SUBTITLE_CLOUD_MODEL,
  DEFAULT_SUBTITLE_ENGINE,
  subtitleEngineSchema,
  subtitleModelIdSchema,
  subtitleModelsStateSchema,
  subtitleStatusSchema,
  type SubtitleEngine,
  type SubtitleModelId,
  type SubtitleModelsState,
  type SubtitleStatus,
} from '@hostbridge/shared';
import type { ModelManager } from './model-manager';
import type { KeyManager } from './key-store';
import type { MintResult } from './cloud-token';
import type { CloudFailure } from './cloud-errors';

/** The part of Electron's UtilityProcess the service uses. */
export interface WorkerHandle {
  postMessage(message: unknown, transfer?: MessagePortMain[]): void;
  on(event: 'message', listener: (message: unknown) => void): unknown;
  on(event: 'exit', listener: (code: number) => void): unknown;
  kill(): boolean;
}

/** One selectable model: its description, its pinned files and the manager that downloads them. */
export interface ServiceModel {
  id: SubtitleModelId;
  label: string;
  description: string;
  approxExtraMemoryMb: number;
  numThreads: number;
  /** Which pinned file is which. */
  names: { encoder: string; decoder: string; joiner: string; tokens: string; vad: string };
  manager: ModelManager;
}

export interface SubtitleServiceOptions {
  /** The selectable models (all use the same pipeline). The first is the default. */
  models: readonly ServiceModel[];
  /** Starts the utility process. */
  fork: () => WorkerHandle;
  onStatus: (status: SubtitleStatus) => void;
  /** Model state for the Settings tab (throttled by the service). */
  onModelInfo?: (state: SubtitleModelsState) => void;
  /** The saved choice (must not throw; unknown values become the default). */
  loadSelected: () => Promise<SubtitleModelId>;
  saveSelected: (id: SubtitleModelId) => Promise<void>;
  /** Removes data of models that no longer exist (through a ModelManager's remove). Best effort, once. */
  cleanupLegacy?: () => Promise<void>;
  log?: (message: string, data?: Record<string, string | number>) => void;
  /** The user's AssemblyAI keys (ADR-0018). Without it the cloud engine is unavailable. */
  keys?: KeyManager;
  /** Trades a key for a temporary token (runs in main; the key never leaves it). */
  mintToken?: (secret: string) => Promise<MintResult>;
  /** The saved engine choice: 'local' unless the user chose cloud (must not throw). */
  loadEngine?: () => Promise<SubtitleEngine>;
  saveEngine?: (engine: SubtitleEngine) => Promise<void>;
  /** Stop the engine after the window was hidden this long (ms). Default 2 minutes. */
  hiddenStopMs?: number;
}

/** A final subtitle line copied to main while browser pasting is on. Ids: `${sourceId}:${seq}`. */
export interface FinalLine {
  sourceId: string;
  seq: number;
  text: string;
}

/** Receiver of the copies (the browser's paster). */
export interface LineSink {
  onLine(line: FinalLine): void;
  /** A source started or stopped speaking; its line comes later, or never (a noise). */
  onSpeaking?(sourceId: string, speaking: boolean): void;
  /** Subtitles ended (stop, worker exit, error): drop everything kept from the lines. */
  onStop(): void;
}

export interface SubtitleService {
  /**
   * Starts (sink) or stops (null) the copy of final lines for pasting into the browser (ADR-0033).
   * Nothing is posted to main while it is null.
   */
  setPasting(sink: LineSink | null): void;
  /** Gives the service the main end of the audio port (from the preload). */
  attachPort(port: MessagePortMain): void;
  start(): Promise<void>;
  stop(): void;
  status(): SubtitleStatus;
  setWindowVisible(visible: boolean): void;
  listModels(): Promise<SubtitleModelsState>;
  /** Saves the choice; it applies when subtitles next start. Rejects unknown ids. */
  selectModel(id: SubtitleModelId): Promise<void>;
  /** The saved engine; 'local' by default. */
  getEngine(): Promise<SubtitleEngine>;
  /** Cloud needs `confirmed` and at least one key. Applies when subtitles next start. */
  setEngine(engine: SubtitleEngine, confirmed: boolean): Promise<void>;
  /** Downloads one model without starting recognition. No-op if ready; rejects if one runs. */
  downloadModel(id: SubtitleModelId): Promise<void>;
  cancelDownload(): void;
  /** Rejects while that model is in use or a download is active. */
  removeModel(id: SubtitleModelId): Promise<void>;
}

const INFO_INTERVAL_MS = 200;
const MB = 1_000_000;

class DownloadCancelled extends Error {}

interface ActiveDownload {
  id: SubtitleModelId;
  owner: 'start' | 'user';
  controller: AbortController;
  promise: Promise<void>;
}

const CLOUD_USED_UP = 'All cloud keys are used up. Using the local engine.';
const NO_PROGRESS = { downloadedBytes: 0, totalBytes: 0, percent: 0, currentFile: '' };

/** Lifecycle of the engine: model check and download, worker start, stop. Started lazily. */
export function createSubtitleService(options: SubtitleServiceOptions): SubtitleService {
  const hiddenStopMs = options.hiddenStopMs ?? 120_000;
  const byId = new Map(options.models.map((m) => [m.id, m]));
  const first = options.models[0];
  if (!first) throw new Error('No subtitle model configured');
  const defaultModel: ServiceModel = first;
  let selected: SubtitleModelId = defaultModel.id;
  let legacyDone = false;
  let selectedLoaded = false;
  let status: SubtitleStatus = { state: 'off' };
  let worker: WorkerHandle | null = null;
  let port: MessagePortMain | null = null;
  let download: ActiveDownload | null = null;
  let progress = NO_PROGRESS;
  const modelError = new Map<SubtitleModelId, string>();
  /** Missing key = not checked yet. Set after a check, a finished download or a removal. */
  const readyCache = new Map<SubtitleModelId, boolean>();
  /** Models the running engine uses (they cannot be removed). Empty while off. */
  let inUse = new Set<SubtitleModelId>();
  /** Generation of a start() that waits for the download (its status follows the progress). */
  let startGen: number | null = null;
  /** Byte weights of a start()'s downloads, so the status percent covers all of them. */
  let startPlan = { before: 0, total: 0 };
  let lastInfoAt = 0;
  let infoTimer: ReturnType<typeof setTimeout> | undefined;
  let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped by every start and stop, so a late result of an old start is ignored. */
  let generation = 0;
  let engine: SubtitleEngine | null = null;
  let runningEngine: SubtitleEngine = 'local';
  let startNote: string | undefined;
  let pasteSink: LineSink | null = null;
  const tellWorker = (to: WorkerHandle | null): void =>
    to?.postMessage({ type: 'copy-lines', enabled: pasteSink !== null });

  const setStatus = (next: SubtitleStatus): void => {
    status = subtitleStatusSchema.parse(next);
    options.onStatus(status);
  };

  function model(id: SubtitleModelId): ServiceModel {
    const found = byId.get(subtitleModelIdSchema.parse(id));
    if (!found) throw new Error('Unknown subtitle model');
    return found;
  }

  async function loadSelection(): Promise<void> {
    if (selectedLoaded) return;
    if (!legacyDone) {
      legacyDone = true;
      // The removed streaming model's folder, deleted through the app's own manager.
      await options.cleanupLegacy?.().catch((error: unknown) => {
        options.log?.('legacy model cleanup failed', { error: String(error).slice(0, 200) });
      });
    }
    const saved = await options.loadSelected();
    selectedLoaded = true;
    selected = byId.has(saved) ? saved : defaultModel.id;
  }

  async function checkReady(id: SubtitleModelId): Promise<boolean> {
    let ok = readyCache.get(id);
    if (ok === undefined) {
      ok = await model(id).manager.isReady();
      // A download that ran meanwhile has the newer answer.
      if (!readyCache.has(id)) readyCache.set(id, ok);
      ok = readyCache.get(id) ?? ok;
    }
    return ok;
  }

  async function getEngine(): Promise<SubtitleEngine> {
    if (engine === null) {
      const saved = subtitleEngineSchema.safeParse(await (options.loadEngine?.() ?? undefined));
      engine = saved.success ? saved.data : DEFAULT_SUBTITLE_ENGINE;
    }
    return engine;
  }

  async function setEngine(next: SubtitleEngine, confirmed: boolean): Promise<void> {
    const parsed = subtitleEngineSchema.parse(next);
    if (parsed === 'cloud') {
      // The privacy notice must have been accepted, and there must be a key to use.
      if (confirmed !== true) throw new Error('Cloud subtitles need your confirmation');
      const keys = options.keys;
      if (!keys || (await keys.state()).keys.length === 0) throw new Error('Add a key first');
    }
    await options.saveEngine?.(parsed);
    engine = parsed;
  }

  /** A temporary token for the worker. Skips keys AssemblyAI refuses; the secret stays here. */
  async function answerTokenRequest(child: WorkerHandle, reqId: number): Promise<void> {
    const reply = (m: Record<string, unknown>): void => {
      if (worker === child) child.postMessage({ type: 'token', reqId, ...m });
    };
    const keys = options.keys;
    const mint = options.mintToken;
    if (!keys || !mint) return reply({ result: 'none' });
    for (let i = 0; i < 25; i++) {
      const key = await keys.acquire();
      if (!key) return reply({ result: 'none' });
      const minted = await mint(key.secret);
      if (minted.ok) return reply({ result: 'ok', token: minted.token, keyId: key.id });
      if (minted.failure === 'other' || minted.failure === 'token')
        return reply({ result: 'later' });
      await keys.report(key.id, minted.failure); // try the next key
    }
    return reply({ result: 'later' });
  }

  function teardown(): void {
    pasteSink?.onStop();
    void options.keys?.flush();
    // Stopping subtitles ends a download that subtitles started; a Settings download goes on.
    if (download?.owner === 'start') download.controller.abort();
    worker?.kill();
    worker = null;
    inUse = new Set();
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
    emitModelInfo(true);
  }

  function snapshot(): SubtitleModelsState {
    return subtitleModelsStateSchema.parse({
      selected,
      models: options.models.map((m) => {
        const { manager } = m;
        const downloading = download?.id === m.id;
        const installed = !downloading && readyCache.get(m.id) === true;
        const error = modelError.get(m.id);
        const state = downloading
          ? 'downloading'
          : installed
            ? 'ready'
            : error !== undefined
              ? 'error'
              : 'missing';
        return {
          id: m.id,
          label: m.label,
          description: m.description,
          downloadMb: Math.round(manager.totalBytes / MB),
          approxExtraMemoryMb: m.approxExtraMemoryMb,
          state,
          installed,
          sizeBytes: manager.totalBytes,
          modelName: manager.modelName,
          revision: manager.revision,
          folder: manager.dir,
          downloadedBytes: downloading
            ? progress.downloadedBytes
            : installed
              ? manager.totalBytes
              : 0,
          totalBytes: downloading ? progress.totalBytes : manager.totalBytes,
          percent: downloading ? progress.percent : installed ? 100 : 0,
          currentFile: downloading ? progress.currentFile : '',
          ...(state === 'error' && error !== undefined ? { message: error } : {}),
        };
      }),
    });
  }

  /** Sends the model state; progress events are limited to about 5 per second. */
  function emitModelInfo(force: boolean): void {
    if (!options.onModelInfo) return;
    const send = (): void => {
      lastInfoAt = Date.now();
      options.onModelInfo?.(snapshot());
    };
    const wait = INFO_INTERVAL_MS - (Date.now() - lastInfoAt);
    if (force || wait <= 0) {
      clearTimeout(infoTimer);
      infoTimer = undefined;
      send();
    } else if (!infoTimer) {
      infoTimer = setTimeout(() => {
        infoTimer = undefined;
        send();
      }, wait);
    }
  }

  /** One download at a time, shared by start() and downloadModel(). Joins a running one of the same model. */
  async function runDownload(id: SubtitleModelId, owner: 'start' | 'user'): Promise<void> {
    while (download) {
      if (download.id === id) return download.promise;
      await download.promise.catch(() => undefined); // another model's download: wait for it
    }
    const entry: ActiveDownload = {
      id,
      owner,
      controller: new AbortController(),
      promise: Promise.resolve(),
    };
    download = entry;
    modelError.delete(id);
    progress = NO_PROGRESS;
    entry.promise = (async () => {
      try {
        emitModelInfo(true);
        await model(id).manager.ensure((percent, detail) => {
          progress = { ...progress, ...detail, percent };
          if (startGen !== null && startGen === generation) {
            const overall =
              startPlan.total > 0 && detail
                ? Math.floor(((startPlan.before + detail.downloadedBytes) / startPlan.total) * 100)
                : percent;
            setStatus({ state: 'downloading', percent: Math.min(100, overall) });
          }
          emitModelInfo(false);
        }, entry.controller.signal);
        readyCache.set(id, true);
      } catch (error) {
        if (entry.controller.signal.aborted) throw new DownloadCancelled();
        modelError.set(id, friendlyError(error));
        options.log?.('model download failed', { error: String(error).slice(0, 200) });
        throw error;
      } finally {
        download = null;
        emitModelInfo(true);
      }
    })();
    return entry.promise;
  }

  async function downloadModel(id: SubtitleModelId): Promise<void> {
    model(id);
    if (download) throw new Error('A model download is already running');
    if (await checkReady(id)) return;
    if (download) throw new Error('A model download is already running');
    try {
      await runDownload(id, 'user');
    } catch (error) {
      if (error instanceof DownloadCancelled) return;
      throw error;
    }
  }

  function cancelDownload(): void {
    download?.controller.abort();
  }

  async function removeModel(id: SubtitleModelId): Promise<void> {
    const m = model(id);
    if (download) throw new Error('Cannot remove a model while a download is running');
    if (status.state !== 'off' && status.state !== 'error' && inUse.has(id)) {
      throw new Error('Cannot remove a model that subtitles are using');
    }
    await m.manager.remove();
    readyCache.set(id, false);
    modelError.delete(id);
    emitModelInfo(true);
  }

  async function listModels(): Promise<SubtitleModelsState> {
    await loadSelection();
    for (const m of options.models) if (!download) await checkReady(m.id);
    return snapshot();
  }

  async function selectModel(id: SubtitleModelId): Promise<void> {
    model(id);
    await loadSelection();
    await options.saveSelected(id);
    selected = id;
    emitModelInfo(true);
  }

  async function start(): Promise<void> {
    if (status.state !== 'off' && status.state !== 'error') return;
    const mine = ++generation;
    const alive = (): boolean => mine === generation;
    try {
      setStatus({ state: 'downloading', percent: 0 });
      await loadSelection();
      if (!alive()) return;
      const chosen = byId.get(selected) ?? defaultModel;
      inUse = new Set([chosen.id]);
      const wantCloud = (await getEngine()) === 'cloud';
      const cloudUsable = wantCloud && (await (options.keys?.hasUsable() ?? false));
      if (!alive()) return;
      const ready = await checkReady(chosen.id);
      if (!alive()) return;
      // Cloud mode needs no download; the local files are only a fallback if they are installed.
      const needLocal = !cloudUsable;
      startPlan = { before: 0, total: ready || !needLocal ? 0 : chosen.manager.totalBytes };
      startGen = mine;
      try {
        if (!ready && needLocal) await runDownload(chosen.id, 'start');
      } finally {
        if (startGen === mine) startGen = null;
      }
      if (!alive()) return;
      startNote = wantCloud && !cloudUsable ? CLOUD_USED_UP : undefined;
      runningEngine = cloudUsable ? 'cloud' : 'local';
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
          kind: 'subtitle-stopped',
        });
      });
      child.on('message', (message) => {
        if (worker !== child || !alive()) return;
        const m = message as { type?: unknown; message?: unknown };
        if (m.type === 'line') {
          const l = m as { sourceId?: unknown; seq?: unknown; text?: unknown };
          if (
            pasteSink &&
            typeof l.sourceId === 'string' &&
            l.sourceId.length <= 64 &&
            typeof l.seq === 'number' &&
            Number.isInteger(l.seq) &&
            typeof l.text === 'string'
          ) {
            pasteSink.onLine({ sourceId: l.sourceId, seq: l.seq, text: l.text });
          }
        } else if (m.type === 'speaking') {
          const { sourceId, speaking } = m as { sourceId?: unknown; speaking?: unknown };
          if (typeof sourceId !== 'string' || sourceId.length > 64) return;
          if (typeof speaking === 'boolean') pasteSink?.onSpeaking?.(sourceId, speaking);
        } else if (m.type === 'ready') {
          tellWorker(child);
          setStatus({
            state: 'on',
            engine: runningEngine,
            ...(startNote ? { message: startNote } : {}),
          });
        } else if (m.type === 'fallback') {
          runningEngine = 'local';
          setStatus({ state: 'on', engine: 'local', message: CLOUD_USED_UP });
        } else if (m.type === 'need-token') {
          const reqId = (m as { reqId?: unknown }).reqId;
          if (typeof reqId === 'number') void answerTokenRequest(child, reqId);
        } else if (m.type === 'key-failure') {
          const f = m as { keyId?: unknown; failure?: unknown };
          if (
            typeof f.keyId === 'string' &&
            (f.failure === 'exhausted' || f.failure === 'invalid' || f.failure === 'rate')
          ) {
            void options.keys?.report(f.keyId, f.failure as CloudFailure);
          }
        } else if (m.type === 'usage') {
          const u = m as { keyId?: unknown; audioSeconds?: unknown; billedSeconds?: unknown };
          if (
            typeof u.keyId === 'string' &&
            typeof u.audioSeconds === 'number' &&
            typeof u.billedSeconds === 'number' &&
            Number.isFinite(u.audioSeconds + u.billedSeconds)
          ) {
            void options.keys?.addUsage(u.keyId, u.audioSeconds, u.billedSeconds);
          }
        } else if (m.type === 'log') {
          options.log?.(String(m.message).slice(0, 200));
        } else if (m.type === 'error') {
          options.log?.('subtitle worker error', { message: String(m.message).slice(0, 200) });
          stop();
          setStatus({
            state: 'error',
            message:
              m.message === 'cloud-unavailable-no-local'
                ? 'All cloud keys are used up and the local model is not downloaded. Download it in Settings > Subtitles.'
                : 'The subtitle engine could not start.',
            kind:
              m.message === 'cloud-unavailable-no-local' ? 'subtitle-quota' : 'subtitle-stopped',
          });
        }
      });
      const { manager, names, numThreads } = chosen;
      const localFiles = (await checkReady(chosen.id)) // true after the download above
        ? {
            encoder: manager.pathOf(names.encoder),
            decoder: manager.pathOf(names.decoder),
            joiner: manager.pathOf(names.joiner),
            tokens: manager.pathOf(names.tokens),
            vad: manager.pathOf(names.vad),
            numThreads,
          }
        : {};
      child.postMessage(
        {
          type: 'init',
          ...localFiles,
          ...(cloudUsable ? { cloud: { model: SUBTITLE_CLOUD_MODEL, languages: [] } } : {}),
        },
        [port],
      );
    } catch (error) {
      if (!alive()) return;
      if (error instanceof DownloadCancelled) {
        generation++;
        teardown();
        setStatus({ state: 'off' });
        return;
      }
      options.log?.('subtitle start failed', { error: String(error).slice(0, 200) });
      teardown();
      setStatus({
        state: 'error',
        message: friendlyError(error),
        kind:
          error instanceof Error && error.message.includes('integrity')
            ? 'subtitle-model'
            : 'subtitle-network',
      });
    }
  }

  function friendlyError(error: unknown): string {
    return error instanceof Error && error.message.includes('integrity')
      ? 'The speech model download was damaged. Try again.'
      : 'Could not get the speech model. Check the internet connection and try again.';
  }

  return {
    setPasting(sink) {
      pasteSink = sink;
      tellWorker(worker);
    },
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
    listModels,
    selectModel,
    downloadModel,
    cancelDownload,
    removeModel,
    getEngine,
    setEngine,
    setWindowVisible(visible) {
      clearTimeout(hiddenTimer);
      if (!visible && status.state !== 'off') hiddenTimer = setTimeout(stop, hiddenStopMs);
    },
  };
}
