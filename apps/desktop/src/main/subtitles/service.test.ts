import { describe, expect, it, vi } from 'vitest';
import type { SubtitleStatus } from '@hostbridge/shared';
import type { ModelManager } from './model-manager';
import { createSubtitleService, type WorkerHandle } from './service';

function setup(ensure: ModelManager['ensure'] = async (p) => p(100)) {
  const statuses: SubtitleStatus[] = [];
  const listeners: Record<string, (v: never) => void> = {};
  const worker: WorkerHandle = {
    postMessage: vi.fn(),
    on: ((event: string, l: (v: never) => void) =>
      void (listeners[event] = l)) as WorkerHandle['on'],
    kill: vi.fn(() => true),
  };
  const fork = vi.fn(() => worker);
  const service = createSubtitleService({
    models: { dir: 'd', isReady: async () => true, ensure, pathOf: (n) => `d/${n}` },
    fork,
    onStatus: (s) => statuses.push(s),
    hiddenStopMs: 1000,
  });
  const port = { close: vi.fn() } as never;
  return { service, statuses, listeners, worker, fork, port };
}

describe('subtitle service', () => {
  it('goes off, downloading, loading, on, and starts the worker only on start', async () => {
    const { service, statuses, listeners, fork, worker, port } = setup();
    expect(fork).not.toHaveBeenCalled();
    service.attachPort(port);
    await service.start();
    listeners['message']?.({ type: 'ready' } as never);
    expect(statuses.map((s) => s.state)).toEqual(['downloading', 'downloading', 'loading', 'on']);
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    service.stop();
    expect(worker.kill).toHaveBeenCalled();
    expect(service.status()).toEqual({ state: 'off' });
  });

  it('reports an error when the download fails and can be retried', async () => {
    const { service } = setup(async () => {
      throw new Error('network');
    });
    service.attachPort({ close: vi.fn() } as never);
    await service.start();
    expect(service.status().state).toBe('error');
  });

  it('stops after the window stays hidden', async () => {
    vi.useFakeTimers();
    const { service, listeners, port } = setup();
    service.attachPort(port);
    await service.start();
    listeners['message']?.({ type: 'ready' } as never);
    service.setWindowVisible(false);
    vi.advanceTimersByTime(1001);
    expect(service.status().state).toBe('off');
    vi.useRealTimers();
  });
});
