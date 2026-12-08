import { describe, expect, it } from 'vitest';
import { loadRuntimeConfig } from './config';
import { buildEnvironmentList, customUrls, effectiveSelection, isSelectable } from './environments';
import { toChoices } from './environment-choices';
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
    const prod = toChoices(list).find((c) => c.id === 'prod');
    expect(prod).toMatchObject({
      label: 'Prod',
      apiUrl: null,
      livekitUrl: null,
      selectable: false,
    });
    expect(isSelectable(list, { apiId: 'prod', livekitId: 'prod' })).toBe(false);
    expect(isSelectable(list, { apiId: 'dev', livekitId: 'prod' })).toBe(false);
    expect(isSelectable(list, { apiId: 'dev', livekitId: 'preprod' })).toBe(true);
  });

  it('treats an invalid value of another environment as not set, but fails for the own one', () => {
    const bad = { prod: { api: 'http://insecure.example.com', livekit: 'wss://x.example.com' } };
    expect(buildEnvironmentList(bad, 'dev')[2]).toMatchObject({ apiUrl: null });
    expect(() => buildEnvironmentList(bad, 'prod')).toThrow();
  });
});

describe('effectiveSelection and config', () => {
  it.each([
    ['dev', 'http://127.0.0.1:8787'],
    ['preprod', 'http://100.1.2.3:8787'],
  ] as const)('defaults to the build environment (%s)', (own, api) => {
    const config = loadRuntimeConfig(
      {
        MODE: own,
        MAIN_VITE_API_URL: own === 'preprod' ? raw.preprod.api : undefined,
        MAIN_VITE_LIVEKIT_URL: own === 'preprod' ? raw.preprod.livekit : undefined,
      },
      { environments: buildEnvironmentList(raw, own) },
    );
    expect(config.apiUrl).toBe(api);
    expect(config.selection).toEqual({ apiId: own, livekitId: own });
  });

  it('falls back to the default for an unknown, unset or not-set id', () => {
    const list = buildEnvironmentList({ preprod: raw.preprod }, 'preprod');
    expect(effectiveSelection(list, 'preprod', {})).toEqual({
      apiId: 'preprod',
      livekitId: 'preprod',
    });
    expect(
      effectiveSelection(list, 'preprod', { apiId: 'prod', livekitId: 'nope' as never }),
    ).toEqual({
      apiId: 'preprod',
      livekitId: 'preprod',
    });
  });

  it('applies a saved choice per target and only the chosen origins reach the CSP', () => {
    const config = loadRuntimeConfig(
      {
        MODE: 'preprod',
        MAIN_VITE_API_URL: raw.preprod.api,
        MAIN_VITE_LIVEKIT_URL: raw.preprod.livekit,
      },
      { environments: all, saved: { apiId: 'prod', livekitId: 'dev' } },
    );
    expect(config.apiUrl).toBe('https://api.example.com');
    expect(config.livekitUrl).toBe('ws://127.0.0.1:7880');
    expect(config.env).toBe('preprod');
    expect(config.connectOrigins).toEqual([
      'https://api.example.com',
      'ws://127.0.0.1:7880',
      'http://127.0.0.1:7880',
    ]);
    const csp = buildCsp(false, config.connectOrigins);
    expect(csp).toContain('connect-src');
    expect(csp).not.toContain('100.1.2.3');
    expect(csp).not.toContain('*');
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

describe('config with a typed address', () => {
  const list = buildEnvironmentList({ preprod: raw.preprod }, 'preprod');
  it('replaces the list in dev and preprod builds, over plain http/ws', () => {
    for (const mode of ['dev', 'preprod'] as const) {
      const config = loadRuntimeConfig(
        { MODE: mode },
        { environments: list, customAddress: '100.64.0.5' },
      );
      expect(config.apiUrl).toBe('http://100.64.0.5:8787');
      expect(config.livekitUrl).toBe('ws://100.64.0.5:7880');
    }
  });

  it('is ignored in a prod build', () => {
    const config = loadRuntimeConfig(
      {
        MODE: 'prod',
        MAIN_VITE_API_URL: 'https://api.example.com',
        MAIN_VITE_LIVEKIT_URL: 'wss://l.example.com',
      },
      { customAddress: '100.64.0.5' },
    );
    expect(config.apiUrl).toBe('https://api.example.com');
    expect(config.livekitUrl).toBe('wss://l.example.com');
  });

  it('does not need https even when prod is selected in a non-prod build', () => {
    const config = loadRuntimeConfig(
      { MODE: 'dev' },
      {
        environments: list,
        saved: { apiId: 'prod', livekitId: 'prod' },
        customAddress: '100.64.0.5',
      },
    );
    expect(config.apiUrl).toBe('http://100.64.0.5:8787');
  });

  it('uses the list when no address is typed', () => {
    const config = loadRuntimeConfig(
      { MODE: 'preprod' },
      { environments: list, customAddress: null },
    );
    expect(config.apiUrl).toBe('http://100.1.2.3:8787');
  });
});
