import { describe, expect, it } from 'vitest';
import { LOCAL_API_URL, LOCAL_LIVEKIT_URL, loadRuntimeConfig, resolveEnvironment } from './config';

describe('loadRuntimeConfig', () => {
  it('defaults to the local development services (loopback only)', () => {
    const config = loadRuntimeConfig({});
    expect(config.apiUrl).toBe(LOCAL_API_URL);
    expect(config.livekitUrl).toBe(LOCAL_LIVEKIT_URL);
    expect(config.connectOrigins).toEqual([
      'http://127.0.0.1:8787',
      'ws://127.0.0.1:7880',
      'http://127.0.0.1:7880',
    ]);
  });

  it('treats empty values as not set', () => {
    expect(loadRuntimeConfig({ MAIN_VITE_API_URL: '' }).apiUrl).toBe(LOCAL_API_URL);
  });

  it('derives exact origins for a production setup', () => {
    const config = loadRuntimeConfig({
      MAIN_VITE_API_URL: 'https://api.example.com/some/path',
      MAIN_VITE_LIVEKIT_URL: 'wss://live.example.com',
    });
    expect(config.apiUrl).toBe('https://api.example.com');
    expect(config.livekitUrl).toBe('wss://live.example.com');
    expect(config.connectOrigins).toEqual([
      'https://api.example.com',
      'wss://live.example.com',
      'https://live.example.com',
    ]);
  });

  it.each([
    ['not a URL', { MAIN_VITE_API_URL: 'nope' }],
    ['an API URL with the wrong scheme', { MAIN_VITE_API_URL: 'ftp://x.example' }],
    ['a LiveKit URL with the wrong scheme', { MAIN_VITE_LIVEKIT_URL: 'https://x.example' }],
    ['credentials in a URL', { MAIN_VITE_API_URL: 'https://user:pass@api.example.com' }],
  ])('rejects %s', (_name, env) => {
    expect(() => loadRuntimeConfig(env)).toThrow();
  });

  it('maps build modes to environments; only preprod and prod are explicit', () => {
    expect(resolveEnvironment(undefined)).toBe('dev');
    expect(resolveEnvironment('development')).toBe('dev');
    expect(resolveEnvironment('production')).toBe('dev'); // a plain build stays local
    expect(resolveEnvironment('preprod')).toBe('preprod');
    expect(resolveEnvironment('prod')).toBe('prod');
    expect(() => resolveEnvironment('staging')).toThrow(/Unknown build mode/);
  });

  it('dev is the default environment', () => {
    expect(loadRuntimeConfig({}).env).toBe('dev');
    expect(loadRuntimeConfig({ MODE: 'dev' }).env).toBe('dev');
  });

  it('preprod uses the given Tailscale addresses and never falls back to local', () => {
    const config = loadRuntimeConfig({
      MODE: 'preprod',
      MAIN_VITE_API_URL: 'http://100.64.0.1:8787',
      MAIN_VITE_LIVEKIT_URL: 'ws://100.64.0.1:7880',
    });
    expect(config).toMatchObject({
      env: 'preprod',
      apiUrl: 'http://100.64.0.1:8787',
      livekitUrl: 'ws://100.64.0.1:7880',
    });
    expect(() => loadRuntimeConfig({ MODE: 'preprod' })).toThrow(/MAIN_VITE_API_URL is required/);
    expect(() =>
      loadRuntimeConfig({ MODE: 'preprod', MAIN_VITE_API_URL: 'http://100.64.0.1:8787' }),
    ).toThrow(/MAIN_VITE_LIVEKIT_URL is required/);
  });

  it('prod needs https and wss addresses', () => {
    expect(() => loadRuntimeConfig({ MODE: 'prod' })).toThrow(/required in prod/);
    expect(() =>
      loadRuntimeConfig({
        MODE: 'prod',
        MAIN_VITE_API_URL: 'http://api.example.com',
        MAIN_VITE_LIVEKIT_URL: 'wss://live.example.com',
      }),
    ).toThrow(/https:/);
    expect(
      loadRuntimeConfig({
        MODE: 'prod',
        MAIN_VITE_API_URL: 'https://api.example.com',
        MAIN_VITE_LIVEKIT_URL: 'wss://live.example.com',
      }).env,
    ).toBe('prod');
  });
});
