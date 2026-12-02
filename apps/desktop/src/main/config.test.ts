import { describe, expect, it } from 'vitest';
import { LOCAL_API_URL, LOCAL_LIVEKIT_URL, loadRuntimeConfig } from './config';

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
});
