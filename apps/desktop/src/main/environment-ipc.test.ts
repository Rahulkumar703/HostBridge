import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_HOST, APP_SCHEME, IPC } from '@hostbridge/shared';

const h = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, payload?: unknown) => Promise<unknown>>(),
  relaunch: vi.fn(),
  quit: vi.fn(),
}));

const health = vi.hoisted(() => ({ ok: true, calls: [] as string[] }));
vi.mock('./server-health', () => ({
  checkServerHealth: async (address: string) => {
    health.calls.push(address);
    return health.ok;
  },
}));

vi.mock('electron', () => ({
  app: { isPackaged: true, relaunch: h.relaunch, quit: h.quit },
  ipcMain: { handle: (c: string, fn: never) => h.handlers.set(c, fn) },
}));

import { registerEnvironmentIpc } from './environment-ipc';
import { buildEnvironmentList } from './environments';

const mainFrame = { origin: `${APP_SCHEME}://${APP_HOST}` };
const webContents = { mainFrame };
const win = { webContents };
const good = { sender: webContents, senderFrame: mainFrame };
const log = { info: vi.fn() };
const buildOf = (buildEnv: 'preprod' | 'prod' = 'preprod') => buildEnv;
const list = buildEnvironmentList(
  { preprod: { api: 'http://100.1.2.3:8787', livekit: 'ws://100.1.2.3:7880' } },
  'preprod',
);
const call = (c: string, e: unknown, p?: unknown) => {
  const fn = h.handlers.get(c);
  if (!fn) throw new Error('no handler');
  return fn(e, p);
};

let dir: string;
let file: string;
beforeEach(async () => {
  vi.clearAllMocks();
  h.handlers.clear();
  health.ok = true;
  health.calls.length = 0;
  dir = await mkdtemp(join(tmpdir(), 'hb-envipc-'));
  file = join(dir, 'sel.json');
  registerEnvironmentIpc(win as never, {
    environments: list,
    buildEnv: 'preprod',
    active: { apiId: 'preprod', livekitId: 'preprod' },
    file,
    log: log as never,
  });
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const channels = [
  IPC.getEnvironmentState,
  IPC.setEnvironmentSelection,
  IPC.checkServerAddress,
  IPC.setServerAddress,
  IPC.restartApp,
];

describe('environment IPC', () => {
  it('registers exactly its five channels', () => {
    expect([...h.handlers.keys()].sort()).toEqual([...channels].sort());
  });

  it('refuses an untrusted sender on every channel', async () => {
    const bad = [
      { sender: {}, senderFrame: mainFrame },
      { sender: webContents, senderFrame: { origin: 'https://evil.example' } },
      { sender: webContents, senderFrame: null },
    ];
    for (const channel of channels) {
      for (const event of bad) {
        await expect(call(channel, event, { apiId: 'dev', livekitId: 'dev' })).rejects.toThrow();
      }
    }
    expect(h.relaunch).not.toHaveBeenCalled();
  });

  it('reports the list, default selection and build environment', async () => {
    const state = (await call(IPC.getEnvironmentState, good)) as {
      choices: { id: string; selectable: boolean }[];
      selection: unknown;
      buildEnv: string;
    };
    expect(state.buildEnv).toBe('preprod');
    expect(state.selection).toEqual({ apiId: 'preprod', livekitId: 'preprod' });
    expect(state.choices.map((c) => [c.id, c.selectable])).toEqual([
      ['dev', true],
      ['preprod', true],
      ['prod', false],
    ]);
  });

  it('saves a valid choice and asks for a restart, then reports it', async () => {
    await expect(
      call(IPC.setEnvironmentSelection, good, { apiId: 'dev', livekitId: 'preprod' }),
    ).resolves.toEqual({ restartRequired: true });
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      apiId: 'dev',
      livekitId: 'preprod',
    });
    const state = (await call(IPC.getEnvironmentState, good)) as { selection: unknown };
    expect(state.selection).toEqual({ apiId: 'dev', livekitId: 'preprod' });
  });

  it('rejects a not-set entry, an unknown id and a free-text URL', async () => {
    for (const payload of [
      { apiId: 'prod', livekitId: 'dev' },
      { apiId: 'x', livekitId: 'dev' },
      { apiId: 'http://evil.example', livekitId: 'dev' },
      { apiId: 'dev' },
      undefined,
    ]) {
      await expect(call(IPC.setEnvironmentSelection, good, payload)).rejects.toThrow();
    }
    await expect(readFile(file, 'utf8')).rejects.toThrow();
  });

  it('checks a typed address and reports only reachable or not', async () => {
    await expect(call(IPC.checkServerAddress, good, { address: '100.64.0.5' })).resolves.toEqual({
      reachable: true,
    });
    health.ok = false;
    await expect(call(IPC.checkServerAddress, good, { address: '100.64.0.5' })).resolves.toEqual({
      reachable: false,
    });
    for (const address of ['http://x', 'a b', 'u:p@h', '', null]) {
      await expect(call(IPC.checkServerAddress, good, { address })).rejects.toThrow();
    }
  });

  it('saves an address only after it answers, keeps the choice, and reports it', async () => {
    await call(IPC.setEnvironmentSelection, good, { apiId: 'dev', livekitId: 'dev' });
    await expect(call(IPC.setServerAddress, good, { address: '100.64.0.5' })).resolves.toEqual({
      restartRequired: true,
    });
    expect(health.calls).toEqual(['100.64.0.5']);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      apiId: 'dev',
      livekitId: 'dev',
      customAddress: '100.64.0.5',
    });
    const state = (await call(IPC.getEnvironmentState, good)) as {
      customAddress: string | null;
      customAllowed: boolean;
    };
    expect(state.customAddress).toBe('100.64.0.5');
    expect(state.customAllowed).toBe(true);
  });

  it('refuses to save an address that did not answer', async () => {
    health.ok = false;
    await expect(call(IPC.setServerAddress, good, { address: '100.64.0.5' })).rejects.toThrow();
    await expect(readFile(file, 'utf8')).rejects.toThrow();
  });

  it('clears the address without a health check', async () => {
    await call(IPC.setServerAddress, good, { address: '100.64.0.5' });
    health.calls.length = 0;
    health.ok = false;
    await expect(call(IPC.setServerAddress, good, { address: null })).resolves.toEqual({
      restartRequired: true,
    });
    expect(health.calls).toEqual([]);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({});
  });

  it('rejects a malformed address on save', async () => {
    for (const payload of [{ address: 'http://x' }, { address: 'a b' }, {}, undefined]) {
      await expect(call(IPC.setServerAddress, good, payload)).rejects.toThrow();
    }
    expect(health.calls).toEqual([]);
  });

  it('in a prod build offers no typed address, reports unreachable and refuses to save', async () => {
    h.handlers.clear();
    registerEnvironmentIpc(win as never, {
      environments: list,
      buildEnv: buildOf('prod'),
      active: { apiId: 'prod', livekitId: 'prod' },
      file,
      log: log as never,
    });
    await call(IPC.setEnvironmentSelection, good, { apiId: 'dev', livekitId: 'dev' });
    const state = (await call(IPC.getEnvironmentState, good)) as {
      customAddress: unknown;
      customAllowed: boolean;
    };
    expect(state.customAllowed).toBe(false);
    expect(state.customAddress).toBeNull();
    await expect(call(IPC.checkServerAddress, good, { address: '100.64.0.5' })).resolves.toEqual({
      reachable: false,
    });
    await expect(call(IPC.setServerAddress, good, { address: '100.64.0.5' })).rejects.toThrow();
    expect(health.calls).toEqual([]);
  });

  it('restarts through relaunch then quit', async () => {
    await call(IPC.restartApp, good);
    expect(h.relaunch).toHaveBeenCalledOnce();
    expect(h.quit).toHaveBeenCalledOnce();
  });
});
