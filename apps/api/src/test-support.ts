import type { AppConfig } from './config';

/** Configuration for tests only. The secret is a throwaway value, never a real one. */
export const TEST_SECRET = 'unit-test-secret-not-real-0123456789abcdef';

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    livekit: { apiKey: 'test-key', apiSecret: TEST_SECRET, url: 'ws://127.0.0.1:7880' },
    allowedOrigins: ['app://hostbridge', 'http://localhost:5173'],
    ...overrides,
  };
}
