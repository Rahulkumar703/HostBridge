import { describe, expect, it } from 'vitest';
import { loadRuntimeConfig } from './config';
import {
  buildEnvironmentList,
  builtinServer,
  customUrls,
  effectiveSelection,
  serverIdFor,
  sessionFileName,
} from './environments';
import { buildCsp } from './csp';

const raw = {
  dev: {},
  preprod: { api: 'http://100.1.2.3:8787/x', livekit: 'ws://100.1.2.3:7880' },
  prod: { api: 'https://api.example.com', livekit: 'wss://live.example.com' },
};
const all = buildEnvironmentList(raw, 'preprod');

describe('buildEnvironmentList', () => {
  it('lists all three environments as exact origins, dev falling back to local', () => {
    expect(all).toEqual([
      { id: 'dev', apiUrl: 'http://127.0.0.1:8787', livekitUrl: 'ws://127.0.0.1:7880' },
      { id: 'preprod', apiUrl: 'http://100.1.2.3:8787', livekitUrl: 'ws://100.1.2.3:7880' },
      { id: 'prod', apiUrl: 'https://api.example.com', livekitUrl: 'wss://live.example.com' },
    ]);
  });

  it('lists a missing or empty value as not set, and it is not selectable', () => {
    const list = buildEnvironmentList(
      { preprod: raw.preprod, prod: { api: '', livekit: '' } },
      'preprod',
    );
    expect(list.find((e) => e.id === 'prod')).toMatchObject({ apiUrl: null, livekitUrl: null });
    expect(builtinServer(list, 'prod')).toBeNull();
  });

  it('treats an invalid value of another environment as not set, but fails for the own one', () => {
    const bad = { prod: { api: 'http://insecure.example.com', livekit: 'wss://x.example.com' } };
    expect(buildEnvironmentList(bad, 'dev')[2]).toMatchObject({ apiUrl: null });
    expect(() => buildEnvironmentList(bad, 'prod')).toThrow();
  });
});

const own = (mode: 'preprod' | 'prod') =>
  mode === 'preprod'
    ? {
        MODE: 'preprod',
        MAIN_VITE_API_URL: raw.preprod.api,
        MAIN_VITE_LIVEKIT_URL: raw.preprod.livekit,
      }
    : { MODE: 'prod', MAIN_VITE_API_URL: raw.prod.api, MAIN_VITE_LIVEKIT_URL: raw.prod.livekit };

describe('effectiveSelection and config', () => {
  const servers = [{ id: serverIdFor('100.64.0.5'), address: '100.64.0.5' }];

  it.each([
    ['dev', 'http://127.0.0.1:8787'],
    ['preprod', 'http://100.1.2.3:8787'],
  ] as const)('defaults to the built-in server (%s)', (mode, api) => {
    const config = loadRuntimeConfig(mode === 'preprod' ? own('preprod') : { MODE: 'dev' }, {
      environments: buildEnvironmentList(raw, mode),
    });
    expect(config.apiUrl).toBe(api);
    expect(config.selection).toEqual({ serverId: 'builtin' });
  });

  it('exposes the built-in server of the build only', () => {
    expect(builtinServer(all, 'preprod')).toEqual({
      env: 'preprod',
      apiUrl: 'http://100.1.2.3:8787',
      livekitUrl: 'ws://100.1.2.3:7880',
    });
    expect(builtinServer(buildEnvironmentList({}, 'dev'), 'prod')).toBeNull();
  });

  it('falls back to built-in for an unknown id, and ignores saved servers where not allowed', () => {
    expect(effectiveSelection(servers, undefined, true)).toEqual({ serverId: 'builtin' });
    expect(effectiveSelection(servers, 'srv-nope', true)).toEqual({ serverId: 'builtin' });
    expect(effectiveSelection(servers, servers[0]?.id, true)).toEqual({ serverId: servers[0]?.id });
    expect(effectiveSelection(servers, servers[0]?.id, false)).toEqual({ serverId: 'builtin' });
  });

  it('one selected saved server gives BOTH the API and the LiveKit address', () => {
    const config = loadRuntimeConfig(own('preprod'), {
      environments: all,
      servers,
      selectedId: servers[0]?.id,
    });
    expect(config.apiUrl).toBe('http://100.64.0.5:8787');
    expect(config.livekitUrl).toBe('ws://100.64.0.5:7880');
    expect(config.selection).toEqual({ serverId: servers[0]?.id });
    expect(config.connectOrigins).toEqual([
      'http://100.64.0.5:8787',
      'ws://100.64.0.5:7880',
      'http://100.64.0.5:7880',
    ]);
    const csp = buildCsp(false, config.connectOrigins);
    expect(csp).not.toContain('100.1.2.3');
    expect(csp).not.toContain('*');
  });

  it('keeps the sign-in of each server in its own file', () => {
    const a = sessionFileName(serverIdFor('100.64.0.5'));
    const b = sessionFileName(serverIdFor('100.64.0.6'));
    expect(sessionFileName('builtin')).toBe('session.bin');
    expect(new Set([a, b, 'session.bin']).size).toBe(3);
    expect(sessionFileName('../../evil')).toBe('session-evil.bin');
  });

  it('serverIdFor is stable and ignores case and spaces around', () => {
    expect(serverIdFor('Host-A')).toBe(serverIdFor(' host-a '));
    expect(serverIdFor('host-a')).not.toBe(serverIdFor('host-b'));
    expect(serverIdFor('x')).toMatch(/^srv-[0-9a-f]{8}$/);
  });
});

describe('customUrls', () => {
  it('derives API (default 8787) and LiveKit (7880) addresses', () => {
    expect(customUrls('100.64.0.5')).toEqual({
      apiUrl: 'http://100.64.0.5:8787',
      livekitUrl: 'ws://100.64.0.5:7880',
    });
    expect(customUrls(' host-name:9000 ')).toEqual({
      apiUrl: 'http://host-name:9000',
      livekitUrl: 'ws://host-name:7880',
    });
  });

  it.each([
    '',
    'http://x',
    'a b',
    'u:p@host',
    'host:0',
    'host:70000',
    'host/path',
    '-host',
    'host.',
    'host:',
  ])('throws for %j', (bad) => {
    expect(() => customUrls(bad)).toThrow();
  });
});

describe('config with saved servers', () => {
  const list = buildEnvironmentList({ preprod: raw.preprod }, 'preprod');
  const saved = [{ id: serverIdFor('100.64.0.5'), address: '100.64.0.5' }];

  it('uses a saved server in dev and preprod builds, over plain http/ws', () => {
    for (const mode of ['dev', 'preprod'] as const) {
      const config = loadRuntimeConfig(
        { MODE: mode },
        { environments: list, servers: saved, selectedId: saved[0]?.id },
      );
      expect(config.apiUrl).toBe('http://100.64.0.5:8787');
      expect(config.livekitUrl).toBe('ws://100.64.0.5:7880');
    }
  });

  it('is ignored in a prod build', () => {
    const config = loadRuntimeConfig(own('prod'), { servers: saved, selectedId: saved[0]?.id });
    expect(config.apiUrl).toBe('https://api.example.com');
    expect(config.livekitUrl).toBe('wss://live.example.com');
    expect(config.selection).toEqual({ serverId: 'builtin' });
  });

  it('keeps the built-in server while it is selected', () => {
    const config = loadRuntimeConfig(
      { MODE: 'preprod' },
      { environments: list, servers: saved, selectedId: 'builtin' },
    );
    expect(config.apiUrl).toBe('http://100.1.2.3:8787');
  });
});
