import { describe, expect, it, vi } from 'vitest';
import type { SubtitleEngine, SubtitleStatus } from '@hostbridge/shared';
import type { ModelManager } from './model-manager';
import type { KeyManager } from './key-store';
import type { MintResult } from './cloud-token';
import { createSubtitleService, type WorkerHandle } from './service';

function setup(opts: {
  engine?: SubtitleEngine;
  keys?: { id: string; secret: string; state?: 'ready' | 'exhausted' }[];
  mint?: (secret: string) => Promise<MintResult>;
  localInstalled?: boolean;
}) {
  const keyList = (opts.keys ?? []).map((k) => ({ state: 'ready' as const, ...k }));
  const report = vi.fn(async (id: string, failure: string) => {
    const k = keyList.find((x) => x.id === id);
    if (k && failure !== 'other') k.state = 'exhausted';
  });
  const addUsage = vi.fn(async () => undefined);
  const keys = {
    state: async () => ({ encryptionAvailable: true, keys: keyList.map((k) => ({ id: k.id })) }),
    acquire: async () => keyList.find((k) => k.state === 'ready') ?? null,
    hasUsable: async () => keyList.some((k) => k.state === 'ready'),
    report,
    addUsage,
    flush: async () => undefined,
  } as unknown as KeyManager;
  const download = vi.fn(async () => undefined);
  let ready = opts.localInstalled ?? false;
  const manager: ModelManager = {
    dir: 'd',
    modelName: 'm',
    revision: 'r',
    totalBytes: 10,
    isReady: async () => ready,
    ensure: async () => {
      await download();
      ready = true;
    },
    remove: async () => undefined,
    pathOf: (n) => `d/${n}`,
  };
  const listeners: Record<string, (v: never) => void> = {};
  const worker: WorkerHandle = {
    postMessage: vi.fn(),
    on: ((event: string, l: (v: never) => void) =>
      void (listeners[event] = l)) as WorkerHandle['on'],
    kill: vi.fn(() => true),
  };
  let engine: SubtitleEngine = opts.engine ?? 'local';
  const statuses: SubtitleStatus[] = [];
  const service = createSubtitleService({
    models: [
      {
        id: 'parakeet-110m',
        label: 'x',
        description: 'x',
        approxExtraMemoryMb: 1,
        numThreads: 2,
        names: { encoder: 'e', decoder: 'd', joiner: 'j', tokens: 't', vad: 'v' },
        manager,
      },
    ],
    fork: () => worker,
    onStatus: (s) => statuses.push(s),
    loadSelected: async () => 'parakeet-110m',
    saveSelected: async () => undefined,
    keys,
    mintToken: opts.mint ?? (async () => ({ ok: true, token: 'tok' })),
    loadEngine: async () => engine,
    saveEngine: async (e) => void (engine = e),
  });
  service.attachPort({ close: vi.fn() } as never);
  const send = (m: unknown) => listeners['message']?.(m as never);
  const init = () => (worker.postMessage as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
  const replies = () =>
    (worker.postMessage as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0] as Record<string, unknown>)
      .filter((m) => m['type'] === 'token');
  const flush = () => new Promise<void>((r) => setTimeout(r, 0));
  return { service, send, init, replies, flush, statuses, report, addUsage, download, worker };
}

describe('subtitle service, cloud engine', () => {
  it('is local by default and sends nothing about the cloud to the worker', async () => {
    const t = setup({ keys: [{ id: 'k1', secret: 's1' }] });
    expect(await t.service.getEngine()).toBe('local');
    await t.service.start();
    expect(t.init()).not.toHaveProperty('cloud');
    expect(t.download).toHaveBeenCalled(); // the local model is what runs
  });

  it('cloud needs the confirmation and at least one key', async () => {
    const none = setup({});
    await expect(none.service.setEngine('cloud', true)).rejects.toThrow('key');
    const t = setup({ keys: [{ id: 'k1', secret: 's1' }] });
    await expect(t.service.setEngine('cloud', false)).rejects.toThrow('confirmation');
    expect(await t.service.getEngine()).toBe('local');
    await t.service.setEngine('cloud', true);
    expect(await t.service.getEngine()).toBe('cloud');
    await t.service.setEngine('local', false); // going back never needs a confirmation
    expect(await t.service.getEngine()).toBe('local');
    await expect(t.service.setEngine('banana' as never, true)).rejects.toThrow();
  });

  it('starts the worker in cloud mode without downloading the local model', async () => {
    const t = setup({ engine: 'cloud', keys: [{ id: 'k1', secret: 's1' }] });
    await t.service.start();
    expect(t.download).not.toHaveBeenCalled();
    const init = t.init() as Record<string, unknown>;
    expect(init['cloud']).toMatchObject({ model: 'universal-3-6-pro' });
    expect(init).not.toHaveProperty('encoder'); // local files absent: not installed
    t.send({ type: 'ready' });
    expect(t.service.status()).toEqual({ state: 'on', engine: 'cloud' });
  });

  it('gives the worker local files too, as a fallback, when the model is installed', async () => {
    const t = setup({ engine: 'cloud', keys: [{ id: 'k1', secret: 's1' }], localInstalled: true });
    await t.service.start();
    expect(t.init()).toMatchObject({ encoder: 'd/e', cloud: { model: 'universal-3-6-pro' } });
  });

  it('uses the local engine and says so when every key is already used up at start', async () => {
    const t = setup({ engine: 'cloud', keys: [{ id: 'k1', secret: 's1', state: 'exhausted' }] });
    await t.service.start();
    expect(t.download).toHaveBeenCalled();
    expect(t.init()).not.toHaveProperty('cloud');
    t.send({ type: 'ready' });
    expect(t.service.status()).toMatchObject({
      state: 'on',
      engine: 'local',
      message: expect.stringContaining('used up'),
    });
  });

  it('switches status to local when the worker falls back', async () => {
    const t = setup({ engine: 'cloud', keys: [{ id: 'k1', secret: 's1' }], localInstalled: true });
    await t.service.start();
    t.send({ type: 'ready' });
    t.send({ type: 'fallback', engine: 'local' });
    expect(t.service.status()).toMatchObject({ state: 'on', engine: 'local' });
  });

  it('shows an error when keys run out and there is no local model', async () => {
    const t = setup({ engine: 'cloud', keys: [{ id: 'k1', secret: 's1' }] });
    await t.service.start();
    t.send({ type: 'error', message: 'cloud-unavailable-no-local' });
    expect(t.service.status()).toMatchObject({
      state: 'error',
      message: expect.stringContaining('Download it'),
    });
  });

  it('hands out a token for the first key and never the key itself', async () => {
    const t = setup({ engine: 'cloud', keys: [{ id: 'k1', secret: 'SECRET-1' }] });
    await t.service.start();
    t.send({ type: 'need-token', reqId: 7 });
    await t.flush();
    expect(t.replies()).toEqual([
      { type: 'token', reqId: 7, result: 'ok', token: 'tok', keyId: 'k1' },
    ]);
    expect(JSON.stringify(t.replies())).not.toContain('SECRET-1');
  });

  it('skips a key AssemblyAI refuses and tries the next', async () => {
    const mint = vi.fn(async (secret: string): Promise<MintResult> =>
      secret === 's1' ? { ok: false, failure: 'exhausted' } : { ok: true, token: 'tok2' },
    );
    const t = setup({
      engine: 'cloud',
      keys: [
        { id: 'k1', secret: 's1' },
        { id: 'k2', secret: 's2' },
      ],
      mint,
    });
    await t.service.start();
    t.send({ type: 'need-token', reqId: 1 });
    await t.flush();
    expect(t.report).toHaveBeenCalledWith('k1', 'exhausted');
    expect(t.replies()[0]).toMatchObject({ result: 'ok', token: 'tok2', keyId: 'k2' });
  });

  it('answers "none" when no key is left and "later" on a network failure', async () => {
    const none = setup({
      engine: 'cloud',
      keys: [{ id: 'k1', secret: 's1' }],
      mint: async () => ({ ok: false, failure: 'invalid' }),
    });
    await none.service.start();
    none.send({ type: 'need-token', reqId: 1 });
    await none.flush();
    expect(none.replies()[0]).toMatchObject({ result: 'none' });
    const down = setup({
      engine: 'cloud',
      keys: [{ id: 'k1', secret: 's1' }],
      mint: async () => ({ ok: false, failure: 'other' }),
    });
    await down.service.start();
    down.send({ type: 'need-token', reqId: 2 });
    await down.flush();
    expect(down.replies()[0]).toMatchObject({ result: 'later' });
    expect(down.report).not.toHaveBeenCalled();
  });

  it('records failures and usage reported by the worker, ignoring junk', async () => {
    const t = setup({ engine: 'cloud', keys: [{ id: 'k1', secret: 's1' }] });
    await t.service.start();
    t.send({ type: 'key-failure', keyId: 'k1', failure: 'exhausted' });
    t.send({ type: 'key-failure', keyId: 'k1', failure: 'banana' });
    t.send({ type: 'usage', keyId: 'k1', audioSeconds: 5, billedSeconds: 6 });
    t.send({ type: 'usage', keyId: 'k1', audioSeconds: 'x', billedSeconds: 6 });
    t.send({ type: 'usage', keyId: 'k1', audioSeconds: NaN, billedSeconds: 6 });
    expect(t.report).toHaveBeenCalledTimes(1);
    expect(t.addUsage).toHaveBeenCalledTimes(1);
    expect(t.addUsage).toHaveBeenCalledWith('k1', 5, 6);
  });
});
