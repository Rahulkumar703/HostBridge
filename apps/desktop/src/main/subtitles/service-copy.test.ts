import { describe, expect, it, vi } from 'vitest';
import type { ModelManager } from './model-manager';
import {
  createSubtitleService,
  type LineSink,
  type ServiceModel,
  type WorkerHandle,
} from './service';

function setup() {
  const listeners: Record<string, (v: never) => void> = {};
  const worker: WorkerHandle = {
    postMessage: vi.fn(),
    on: ((event: string, l: (v: never) => void) =>
      void (listeners[event] = l)) as WorkerHandle['on'],
    kill: vi.fn(() => true),
  };
  const manager: ModelManager = {
    dir: 'd',
    modelName: 'm',
    revision: 'r',
    totalBytes: 10,
    isReady: async () => true,
    ensure: async () => undefined,
    remove: async () => undefined,
    pathOf: (n) => `d/${n}`,
  };
  const model: ServiceModel = {
    id: 'parakeet-110m',
    label: 'Small',
    description: 'x',
    approxExtraMemoryMb: 1,
    numThreads: 2,
    names: { encoder: 'e', decoder: 'd', joiner: 'j', tokens: 't', vad: 'v' },
    manager,
  };
  const service = createSubtitleService({
    models: [model],
    fork: () => worker,
    onStatus: () => undefined,
    loadSelected: async () => 'parakeet-110m',
    saveSelected: async () => undefined,
  });
  service.attachPort({ close: vi.fn() } as never);
  const sink = { onLine: vi.fn(), onSpeaking: vi.fn(), onStop: vi.fn() } satisfies LineSink;
  const send = (m: unknown): void => listeners['message']?.(m as never);
  return { service, worker, sink, send };
}

describe('subtitle service copy of lines', () => {
  const copy = (enabled: boolean) => ({ type: 'copy-lines', enabled });

  it('forwards lines and speaking from the worker only while pasting is on', async () => {
    const t = setup();
    await t.service.start();
    t.send({ type: 'line', sourceId: 'mic:a', seq: 1, text: 'hi' });
    expect(t.sink.onLine).not.toHaveBeenCalled();
    t.service.setPasting(t.sink);
    expect(t.worker.postMessage).toHaveBeenLastCalledWith(copy(true));
    t.send({ type: 'line', sourceId: 'mic:a', seq: 2, text: 'hello' });
    t.send({ type: 'line', sourceId: 'mic:a', seq: 'x', text: 'bad' });
    t.send({ type: 'line', sourceId: 5, seq: 3, text: 'bad' });
    t.send({ type: 'speaking', sourceId: 'mic:a', speaking: true });
    t.send({ type: 'speaking', sourceId: 7, speaking: true });
    t.send({ type: 'speaking', sourceId: 'mic:a', speaking: 'x' });
    expect(t.sink.onLine.mock.calls).toEqual([[{ sourceId: 'mic:a', seq: 2, text: 'hello' }]]);
    expect(t.sink.onSpeaking.mock.calls).toEqual([['mic:a', true]]);
    t.service.setPasting(null);
    expect(t.worker.postMessage).toHaveBeenLastCalledWith(copy(false));
    t.send({ type: 'line', sourceId: 'mic:a', seq: 4, text: 'late' });
    expect(t.sink.onLine).toHaveBeenCalledTimes(1);
  });

  it('tells the worker when it becomes ready, and the sink when subtitles stop', async () => {
    const t = setup();
    t.service.setPasting(t.sink);
    await t.service.start();
    t.send({ type: 'ready', engine: 'local' });
    expect(t.worker.postMessage).toHaveBeenCalledWith(copy(true));
    t.service.stop();
    expect(t.sink.onStop).toHaveBeenCalled();
  });
});
