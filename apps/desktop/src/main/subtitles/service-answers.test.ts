import { describe, expect, it, vi } from 'vitest';
import type { ModelManager } from './model-manager';
import {
  createSubtitleService,
  type AnswerSink,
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
  const sink: AnswerSink = { onLine: vi.fn(), onStop: vi.fn() };
  const send = (m: unknown): void => listeners['message']?.(m as never);
  return { service, worker, sink, send };
}

describe('subtitle service answers path', () => {
  it('forwards lines from the worker only while a sink is set', async () => {
    const t = setup();
    await t.service.start();
    t.send({ type: 'line', sourceId: 'mic:a', seq: 1, text: 'hi' });
    expect(t.sink.onLine).not.toHaveBeenCalled();
    t.service.setAnswering(t.sink);
    expect(t.worker.postMessage).toHaveBeenCalledWith({ type: 'answering', enabled: true });
    t.send({ type: 'line', sourceId: 'mic:a', seq: 2, text: 'hello' });
    t.send({ type: 'line', sourceId: 'mic:a', seq: 'x', text: 'bad' });
    t.send({ type: 'line', sourceId: 5, seq: 3, text: 'bad' });
    expect(t.sink.onLine).toHaveBeenCalledTimes(1);
    expect(t.sink.onLine).toHaveBeenCalledWith({ sourceId: 'mic:a', seq: 2, text: 'hello' });
    t.service.setAnswering(null);
    expect(t.worker.postMessage).toHaveBeenLastCalledWith({ type: 'answering', enabled: false });
  });

  it('tells the worker about answering when it becomes ready, and the sink when subtitles stop', async () => {
    const t = setup();
    t.service.setAnswering(t.sink);
    await t.service.start();
    t.send({ type: 'ready', engine: 'local' });
    expect(t.worker.postMessage).toHaveBeenCalledWith({ type: 'answering', enabled: true });
    t.service.stop();
    expect(t.sink.onStop).toHaveBeenCalled();
  });
});
