import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config';

const valid = {
  LIVEKIT_API_KEY: 'k',
  LIVEKIT_API_SECRET: 'a-secret-that-is-at-least-32-characters-long',
  DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/db',
  JWT_SECRET: 'a-jwt-secret-that-is-at-least-32-characters-long',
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

  it('requires a database URL and a long signing secret', () => {
    expect(() => loadConfig(without('DATABASE_URL'))).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...valid, DATABASE_URL: 'mysql://x' })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig(without('JWT_SECRET'))).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ ...valid, JWT_SECRET: 'too-short' })).toThrow(/JWT_SECRET/);
  });

  it('applies the safe limit defaults and never prints secret values in errors', () => {
    const config = loadConfig(valid);
    expect(config.limits).toEqual({
      maxAccounts: 100,
      maxOpenRoomsPerAccount: 3,
      maxRoomsPerAccountPerDay: 20,
    });
    expect(config.trustedProxyHeader).toBeNull();
    try {
      loadConfig({ ...valid, JWT_SECRET: 'short-secret-value' });
    } catch (error) {
      expect(String(error)).not.toContain('short-secret-value');
    }
  });

  it('has no development origins by default in production', () => {
    expect(() => loadConfig({ ...valid, NODE_ENV: 'production' })).toThrow(/ALLOWED_ORIGINS/);
    const config = loadConfig({
      ...valid,
      NODE_ENV: 'production',
      ALLOWED_ORIGINS: 'app://hostbridge',
      TRUSTED_PROXY_HEADER: 'x-real-ip',
    });
    expect(config.allowedOrigins).toEqual(['app://hostbridge']);
    expect(config.allowedOrigins).not.toContain('http://localhost:5173');
  });

  it('requires a trusted proxy header in production (shared rate-limit bucket otherwise)', () => {
    expect(() =>
      loadConfig({ ...valid, NODE_ENV: 'production', ALLOWED_ORIGINS: 'app://hostbridge' }),
    ).toThrow(/TRUSTED_PROXY_HEADER/);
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

  describe('HOSTBRIDGE_ENV', () => {
    it('is dev by default and falls back to the local LiveKit server', () => {
      const config = loadConfig({ ...valid, LIVEKIT_URL: undefined });
      expect(config.env).toBe('dev');
      expect(config.livekit.url).toBe('ws://127.0.0.1:7880');
    });

    it('preprod needs an explicit LiveKit address', () => {
      expect(() => loadConfig({ ...valid, HOSTBRIDGE_ENV: 'preprod' })).toThrow(/LIVEKIT_URL/);
      const config = loadConfig({
        ...valid,
        HOSTBRIDGE_ENV: 'preprod',
        LIVEKIT_URL: 'ws://100.64.0.1:7880',
      });
      expect(config.env).toBe('preprod');
    });

    it('prod applies the production rules and needs wss', () => {
      const prod = { ...valid, HOSTBRIDGE_ENV: 'prod', LIVEKIT_URL: 'wss://live.example.com' };
      expect(() => loadConfig(prod)).toThrow(/ALLOWED_ORIGINS/);
      expect(() => loadConfig({ ...prod, ALLOWED_ORIGINS: 'app://hostbridge' })).toThrow(
        /TRUSTED_PROXY_HEADER/,
      );
      expect(() =>
        loadConfig({
          ...prod,
          LIVEKIT_URL: 'ws://x',
          ALLOWED_ORIGINS: 'a',
          TRUSTED_PROXY_HEADER: 'x',
        }),
      ).toThrow(/wss/);
      expect(
        loadConfig({
          ...prod,
          ALLOWED_ORIGINS: 'app://hostbridge',
          TRUSTED_PROXY_HEADER: 'x-real-ip',
        }).env,
      ).toBe('prod');
    });

    it('rejects an unknown environment name', () => {
      expect(() => loadConfig({ ...valid, HOSTBRIDGE_ENV: 'staging' })).toThrow(/HOSTBRIDGE_ENV/);
    });
  });
});
