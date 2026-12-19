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
  checkApiHealth: async (url: string) => {
    health.calls.push(url);
    return health.ok;
  },
}));

vi.mock('electron', () => ({
  app: { isPackaged: true, relaunch: h.relaunch, quit: h.quit },
  ipcMain: { handle: (c: string, fn: never) => h.handlers.set(c, fn) },
}));

import { registerEnvironmentIpc } from './environment-ipc';
import { MAX_SERVERS, buildEnvironmentList, serverIdFor } from './environments';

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
    active: { serverId: 'builtin' },
    file,
    log: log as never,
  });
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const channels = [
  IPC.getEnvironmentState,
  IPC.setEnvironmentSelection,
  IPC.checkServerAddress,
  IPC.checkServer,
  IPC.addServer,
  IPC.removeServer,
  IPC.restartApp,
];
const idOf = (address: string) => serverIdFor(address);
type State = {
  builtin: { env: string; apiUrl: string; livekitUrl: string };
  servers: { id: string; address: string }[];
  selection: { serverId: string };
  customAllowed: boolean;
};

describe('environment IPC', () => {
  it('registers exactly its channels', () => {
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
        await expect(call(channel, event, { serverId: 'builtin' })).rejects.toThrow();
      }
    }
    expect(h.relaunch).not.toHaveBeenCalled();
  });

  it('reports the built-in server and the default selection, no localhost or prod entry', async () => {
    const state = (await call(IPC.getEnvironmentState, good)) as State;
    expect(state.builtin).toEqual({
      env: 'preprod',
      apiUrl: 'http://100.1.2.3:8787',
      livekitUrl: 'ws://100.1.2.3:7880',
    });
    expect(state.selection).toEqual({ serverId: 'builtin' });
    expect(state.servers).toEqual([]);
    expect(Object.keys(state)).not.toContain('choices');
  });

  it('adds a server after the check, dedupes, and selects a saved one', async () => {
    const added = (await call(IPC.addServer, good, { address: '100.64.0.5', force: false })) as {
      servers: unknown[];
    };
    expect(added.servers).toEqual([{ id: idOf('100.64.0.5'), address: '100.64.0.5' }]);
    expect(health.calls).toEqual(['100.64.0.5']);
    const again = (await call(IPC.addServer, good, { address: '100.64.0.5', force: false })) as {
      servers: unknown[];
    };
    expect(again.servers).toHaveLength(1);
    await expect(
      call(IPC.setEnvironmentSelection, good, { serverId: idOf('100.64.0.5') }),
    ).resolves.toEqual({ restartRequired: true });
    const state = (await call(IPC.getEnvironmentState, good)) as State;
    expect(state.selection).toEqual({ serverId: idOf('100.64.0.5') });
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      servers: [{ id: idOf('100.64.0.5'), address: '100.64.0.5' }],
      selectedId: idOf('100.64.0.5'),
    });
  });

  it('refuses a silent address unless forced', async () => {
    health.ok = false;
    await expect(
      call(IPC.addServer, good, { address: '100.64.0.5', force: false }),
    ).rejects.toThrow();
    await expect(readFile(file, 'utf8')).rejects.toThrow();
    const forced = (await call(IPC.addServer, good, { address: '100.64.0.5', force: true })) as {
      servers: unknown[];
    };
    expect(forced.servers).toHaveLength(1);
  });

  it('refuses the eleventh server', async () => {
    for (let i = 1; i <= MAX_SERVERS; i += 1) {
      await call(IPC.addServer, good, { address: `10.0.0.${i}`, force: true });
    }
    await expect(call(IPC.addServer, good, { address: '10.0.1.1', force: true })).rejects.toThrow();
  });

  it('rejects an unknown id, a URL, a malformed address and an empty payload', async () => {
    for (const payload of [
      { serverId: 'srv-none' },
      { serverId: 'http://evil.example' },
      {},
      undefined,
    ]) {
      await expect(call(IPC.setEnvironmentSelection, good, payload)).rejects.toThrow();
    }
    for (const payload of [
      { address: 'http://x', force: false },
      { address: 'a b', force: true },
      { address: '100.64.0.5' },
      undefined,
    ]) {
      await expect(call(IPC.addServer, good, payload)).rejects.toThrow();
    }
    await expect(readFile(file, 'utf8')).rejects.toThrow();
  });

  it('removes a saved server and falls back to built-in when it was selected', async () => {
    await call(IPC.addServer, good, { address: '100.64.0.5', force: true });
    await call(IPC.setEnvironmentSelection, good, { serverId: idOf('100.64.0.5') });
    const result = (await call(IPC.removeServer, good, { serverId: idOf('100.64.0.5') })) as {
      servers: unknown[];
      selection: unknown;
    };
    expect(result.servers).toEqual([]);
    expect(result.selection).toEqual({ serverId: 'builtin' });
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

  it('checks the built-in and a saved tile by id; an unknown id is not reachable', async () => {
    await expect(call(IPC.checkServer, good, { serverId: 'builtin' })).resolves.toEqual({
      reachable: true,
    });
    expect(health.calls).toEqual(['http://100.1.2.3:8787']);
    await call(IPC.addServer, good, { address: '100.64.0.5', force: true });
    await expect(call(IPC.checkServer, good, { serverId: idOf('100.64.0.5') })).resolves.toEqual({
      reachable: true,
    });
    await expect(call(IPC.checkServer, good, { serverId: 'srv-none' })).resolves.toEqual({
      reachable: false,
    });
  });

  it('in a prod build offers no added servers and refuses to add or select one', async () => {
    await call(IPC.addServer, good, { address: '100.64.0.5', force: true });
    h.handlers.clear();
    registerEnvironmentIpc(win as never, {
      environments: list,
      buildEnv: buildOf('prod'),
      active: { serverId: 'builtin' },
      file,
      log: log as never,
    });
    // The prod entry of this list has no address, so the state itself is refused.
    await expect(call(IPC.getEnvironmentState, good)).rejects.toThrow();
    health.calls.length = 0;
    await expect(
      call(IPC.addServer, good, { address: '100.64.1.1', force: true }),
    ).rejects.toThrow();
    await expect(
      call(IPC.setEnvironmentSelection, good, { serverId: idOf('100.64.0.5') }),
    ).rejects.toThrow();
    await expect(call(IPC.checkServerAddress, good, { address: '100.64.0.5' })).resolves.toEqual({
      reachable: false,
    });
    expect(health.calls).toEqual([]);
  });

  it('restarts through relaunch then quit', async () => {
    await call(IPC.restartApp, good);
    expect(h.relaunch).toHaveBeenCalledOnce();
    expect(h.quit).toHaveBeenCalledOnce();
  });
});
