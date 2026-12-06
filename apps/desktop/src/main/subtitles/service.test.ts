import { describe, expect, it, vi } from 'vitest';
import type { SubtitleModelId, SubtitleModelsState, SubtitleStatus } from '@hostbridge/shared';
import type { ModelManager } from './model-manager';
import { createSubtitleService, type ServiceModel, type WorkerHandle } from './service';

type Ensure = ModelManager['ensure'];
const instant: Ensure = async (p) => p(100);

function manager(id: string, ensure: Ensure, remove = vi.fn(async () => undefined)) {
  let ready = false;
  const m: ModelManager = {
    dir: `d/${id}`,
    modelName: id,
    revision: 'r',
    totalBytes: 1000,
    isReady: async () => ready,
    ensure: async (p, s) => {
      await ensure(p, s);
      ready = true;
    },
    remove: async () => {
      ready = false;
      await remove();
    },
    pathOf: (n) => `d/${id}/${n}`,
  };
  return { m, remove, setReady: (v: boolean) => (ready = v) };
}

function setup(
  opts: {
    small?: Ensure;
    big?: Ensure;
    saved?: SubtitleModelId;
    terms?: string[];
    cleanup?: () => Promise<void>;
  } = {},
) {
  const statuses: SubtitleStatus[] = [];
  const infos: SubtitleModelsState[] = [];
  const listeners: Record<string, (v: never) => void> = {};
  const worker: WorkerHandle = {
    postMessage: vi.fn(),
    on: ((event: string, l: (v: never) => void) =>
      void (listeners[event] = l)) as WorkerHandle['on'],
    kill: vi.fn(() => true),
  };
  const fork = vi.fn(() => worker);
  const small = manager('small', opts.small ?? instant);
  const big = manager('big', opts.big ?? instant);
  const names = { encoder: 'e', decoder: 'd', joiner: 'j', tokens: 't', vad: 'v' };
  const base = { approxExtraMemoryMb: 1, numThreads: 2, names, description: 'x' };
  const models: ServiceModel[] = [
    { id: 'parakeet-110m', label: 'Small', manager: small.m, ...base },
    { id: 'parakeet-0.6b', label: 'Big', manager: big.m, ...base },
  ];
  let saved: SubtitleModelId = opts.saved ?? 'parakeet-110m';
  const saveSelected = vi.fn(async (id: SubtitleModelId) => void (saved = id));
  let storedTerms = opts.terms ?? [];
  const saveTerms = vi.fn(async (t: string[]) => void (storedTerms = t));
  const cleanupLegacy = vi.fn(opts.cleanup ?? (async () => undefined));
  const logs: string[] = [];
  const service = createSubtitleService({
    models,
    fork,
    onStatus: (s) => statuses.push(s),
    onModelInfo: (i) => infos.push(i),
    loadSelected: async () => saved,
    saveSelected,
    loadTerms: async () => storedTerms,
    saveTerms,
    cleanupLegacy,
    log: (m) => logs.push(m),
    hiddenStopMs: 1000,
  });
  const port = { close: vi.fn() } as never;
  service.attachPort(port);
  return {
    service,
    statuses,
    infos,
    listeners,
    worker,
    fork,
    port,
    small,
    big,
    saveSelected,
    saveTerms,
    cleanupLegacy,
    logs,
  };
}

const flush = (): Promise<void> => new Promise((r) => setImmediate(r));
const initOf = (worker: WorkerHandle): Record<string, unknown> =>
  (worker.postMessage as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as Record<string, unknown>;

describe('subtitle service', () => {
  it('goes off, downloading, loading, on, and starts the worker only on start', async () => {
    const { service, statuses, listeners, fork, worker } = setup();
    expect(fork).not.toHaveBeenCalled();
    await service.start();
    listeners['message']?.({ type: 'ready' } as never);
    expect(statuses.map((s) => s.state)).toEqual(['downloading', 'downloading', 'loading', 'on']);
    service.stop();
    expect(worker.kill).toHaveBeenCalled();
    expect(service.status()).toEqual({ state: 'off' });
  });

  it('sends the selected model files, the VAD file, threads and terms to the worker', async () => {
    const { service, worker, small } = setup({ saved: 'parakeet-0.6b', terms: ['Redis'] });
    await service.start();
    expect(initOf(worker)).toMatchObject({
      type: 'init',
      encoder: 'd/big/e',
      vad: 'd/big/v',
      tokens: 'd/big/t',
      numThreads: 2,
      userTerms: ['Redis'],
    });
    expect(initOf(worker)).not.toHaveProperty('secondPass');
    expect(await small.m.isReady()).toBe(false); // only the selected model is downloaded
  });

  it('reports an error when the download fails', async () => {
    const { service } = setup({
      small: async () => {
        throw new Error('network');
      },
    });
    await service.start();
    expect(service.status().state).toBe('error');
  });

  it('logs worker log messages and stops on a worker error', async () => {
    const { service, listeners, logs } = setup();
    await service.start();
    listeners['message']?.({ type: 'log', message: 'queue-drop 1' } as never);
    expect(logs).toContain('queue-drop 1');
    listeners['message']?.({ type: 'error', message: 'x' } as never);
    expect(service.status().state).toBe('error');
  });

  it('persists the selection, rejects unknown ids, defaults to the 110M model', async () => {
    const { service, saveSelected } = setup();
    expect((await service.listModels()).selected).toBe('parakeet-110m');
    await service.selectModel('parakeet-0.6b');
    expect(saveSelected).toHaveBeenCalledWith('parakeet-0.6b');
    expect((await service.listModels()).selected).toBe('parakeet-0.6b');
    await expect(service.selectModel('zipformer-en' as never)).rejects.toThrow();
    await expect(service.downloadModel('../x' as never)).rejects.toThrow();
    await expect(service.removeModel('x' as never)).rejects.toThrow();
    expect(saveSelected).toHaveBeenCalledTimes(1);
  });

  it('removes the old model folder once, best effort, on first use', async () => {
    const { service, cleanupLegacy } = setup({
      cleanup: async () => {
        throw new Error('locked');
      },
    });
    await service.listModels();
    await service.listModels();
    expect(cleanupLegacy).toHaveBeenCalledTimes(1);
  });

  it('keeps a download state per model', async () => {
    let finish: () => void = () => undefined;
    const { service, infos } = setup({
      big: (p) =>
        new Promise<void>((resolve) => {
          p(40, { downloadedBytes: 400, totalBytes: 1000, currentFile: 'enc' });
          finish = resolve;
        }),
    });
    const done = service.downloadModel('parakeet-0.6b');
    await flush();
    await new Promise((r) => setTimeout(r, 250));
    const mid = infos.at(-1)?.models;
    expect(mid?.find((m) => m.id === 'parakeet-0.6b')).toMatchObject({
      state: 'downloading',
      percent: 40,
    });
    expect(mid?.find((m) => m.id === 'parakeet-110m')?.state).toBe('missing');
    await expect(service.downloadModel('parakeet-110m')).rejects.toThrow('already running');
    finish();
    await done;
    const last = infos.at(-1)?.models;
    expect(last?.find((m) => m.id === 'parakeet-0.6b')).toMatchObject({
      state: 'ready',
      installed: true,
    });
    expect(last?.find((m) => m.id === 'parakeet-110m')?.installed).toBe(false);
  });

  it('cancels a Settings download and goes back to missing', async () => {
    const { service } = setup({
      big: (_p, signal) =>
        new Promise<void>((_res, rej) => {
          signal?.addEventListener('abort', () => rej(new Error('aborted')));
        }),
    });
    const done = service.downloadModel('parakeet-0.6b');
    await flush();
    service.cancelDownload();
    await done;
    const state = await service.listModels();
    expect(state.models.find((m) => m.id === 'parakeet-0.6b')?.state).toBe('missing');
  });

  it('goes off when a start download is cancelled', async () => {
    const { service } = setup({
      small: (_p, signal) =>
        new Promise<void>((_res, rej) => {
          signal?.addEventListener('abort', () => rej(new Error('aborted')));
        }),
    });
    const started = service.start();
    await flush();
    await flush();
    service.cancelDownload();
    await started;
    expect(service.status()).toEqual({ state: 'off' });
  });

  it('refuses to remove the model in use or while a download runs, allows an unused one', async () => {
    let finish: () => void = () => undefined;
    let calls = 0;
    const { service, listeners, small, big } = setup({
      small: (p) => {
        if (++calls > 1) return Promise.resolve();
        return new Promise<void>((resolve) => {
          p(10);
          finish = resolve;
        });
      },
    });
    const dl = service.downloadModel('parakeet-110m');
    await flush();
    await expect(service.removeModel('parakeet-0.6b')).rejects.toThrow('download');
    finish();
    await dl;
    await service.start();
    listeners['message']?.({ type: 'ready' } as never);
    await expect(service.removeModel('parakeet-110m')).rejects.toThrow('using');
    expect(small.remove).not.toHaveBeenCalled();
    await service.removeModel('parakeet-0.6b');
    expect(big.remove).toHaveBeenCalledTimes(1);
    service.stop();
    await service.removeModel('parakeet-110m');
    expect(small.remove).toHaveBeenCalledTimes(1);
  });

  it('stops after the window stays hidden', async () => {
    vi.useFakeTimers();
    const { service, listeners } = setup();
    await service.start();
    listeners['message']?.({ type: 'ready' } as never);
    service.setWindowVisible(false);
    vi.advanceTimersByTime(1001);
    expect(service.status().state).toBe('off');
    vi.useRealTimers();
  });
});

describe('subtitle terms', () => {
  it('loads and saves terms, validates them, and tells a running worker', async () => {
    const { service, saveTerms, worker } = setup({ terms: ['Redis'] });
    expect(await service.getTerms()).toEqual(['Redis']);
    await service.setTerms(['Kafka', 'Vite']); // no worker yet: nothing posted
    expect(saveTerms).toHaveBeenCalledWith(['Kafka', 'Vite']);
    expect(worker.postMessage).not.toHaveBeenCalled();
    await service.start();
    await service.setTerms(['Angular']);
    expect(worker.postMessage).toHaveBeenLastCalledWith({ type: 'terms', userTerms: ['Angular'] });
    expect(await service.getTerms()).toEqual(['Angular']);
  });

  it('rejects too many or too long terms and saves nothing', async () => {
    const { service, saveTerms } = setup();
    await expect(service.setTerms(Array(201).fill('a'))).rejects.toThrow();
    await expect(service.setTerms(['x'.repeat(61)])).rejects.toThrow();
    await expect(service.setTerms([1 as never])).rejects.toThrow();
    expect(saveTerms).not.toHaveBeenCalled();
  });
});
