import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config';

const valid = {
  LIVEKIT_API_KEY: 'k',
  LIVEKIT_API_SECRET: 'a-secret-that-is-at-least-32-characters-long',
  HOSTBRIDGE_ALLOW_UNLIMITED_TOKENS: 'dev',
};

/** The valid environment without one variable. */
const without = (name: string) =>
  Object.fromEntries(Object.entries(valid).filter(([key]) => key !== name));

describe('loadConfig', () => {
  it('reads a valid environment and applies local defaults', () => {
    const config = loadConfig(valid);
    expect(config.livekit.apiKey).toBe('k');
    expect(config.livekit.url).toBe('ws://127.0.0.1:7880');
    expect(config.allowedOrigins).toEqual(['app://hostbridge', 'http://localhost:5173']);
  });

  it('parses origins, trimming spaces and dropping empty entries', () => {
    const config = loadConfig({ ...valid, ALLOWED_ORIGINS: ' app://a , ,https://b.example ' });
    expect(config.allowedOrigins).toEqual(['app://a', 'https://b.example']);
  });

  it('accepts a wss LiveKit URL', () => {
    expect(loadConfig({ ...valid, LIVEKIT_URL: 'wss://live.example.com' }).livekit.url).toBe(
      'wss://live.example.com',
    );
  });

  it('fails fast and names the missing variable', () => {
    const withoutKey = without('LIVEKIT_API_KEY');
    expect(() => loadConfig(withoutKey)).toThrow(ConfigError);
    expect(() => loadConfig(withoutKey)).toThrow(/LIVEKIT_API_KEY/);
  });

  it('refuses to start without the explicit "unlimited tokens" development flag', () => {
    const withoutFlag = without('HOSTBRIDGE_ALLOW_UNLIMITED_TOKENS');
    expect(() => loadConfig(withoutFlag)).toThrow(/HOSTBRIDGE_ALLOW_UNLIMITED_TOKENS/);
    expect(() => loadConfig(withoutFlag)).toThrow(/rate limiting is not built yet/);
    for (const wrong of ['', 'true', '1', 'yes', 'DEV', 'production']) {
      expect(() => loadConfig({ ...valid, HOSTBRIDGE_ALLOW_UNLIMITED_TOKENS: wrong })).toThrow(
        /HOSTBRIDGE_ALLOW_UNLIMITED_TOKENS/,
      );
    }
  });

  it('has no development origins by default in production', () => {
    expect(() => loadConfig({ ...valid, NODE_ENV: 'production' })).toThrow(/ALLOWED_ORIGINS/);
    const config = loadConfig({
      ...valid,
      NODE_ENV: 'production',
      ALLOWED_ORIGINS: 'app://hostbridge',
    });
    expect(config.allowedOrigins).toEqual(['app://hostbridge']);
    expect(config.allowedOrigins).not.toContain('http://localhost:5173');
  });

  it('keeps the development origins as the default outside production', () => {
    expect(loadConfig({ ...valid, NODE_ENV: 'development' }).allowedOrigins).toContain(
      'http://localhost:5173',
    );
  });

  it('rejects a short secret without printing it', () => {
    const shortSecret = 'too-short-secret';
    let message = '';
    try {
      loadConfig({ ...valid, LIVEKIT_API_SECRET: shortSecret });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/LIVEKIT_API_SECRET/);
    expect(message).not.toContain(shortSecret);
  });

  it('rejects a LiveKit URL that is not ws or wss', () => {
    expect(() => loadConfig({ ...valid, LIVEKIT_URL: 'http://x' })).toThrow(/LIVEKIT_URL/);
  });
});
