import type { AppDeps } from './app';
import type { AppConfig } from './config';
import type { LiveKitGateway, LiveParticipant } from './livekit-gateway';
import { createLogger } from './logger';

/** Configuration for tests only. Secrets are throwaway values, never real ones. */
export const TEST_SECRET = 'unit-test-secret-not-real-0123456789abcdef';
export const TEST_JWT_SECRET = 'unit-test-jwt-secret-not-real-0123456789abcdef';

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    livekit: { apiKey: 'test-key', apiSecret: TEST_SECRET, url: 'ws://127.0.0.1:7880' },
    databaseUrl: 'postgres://unused:unused@127.0.0.1:1/unused',
    jwtSecret: TEST_JWT_SECRET,
    allowedOrigins: ['app://hostbridge', 'http://localhost:5173'],
    limits: { maxAccounts: 100, maxOpenRoomsPerAccount: 3, maxRoomsPerAccountPerDay: 20 },
    trustedProxyHeader: null,
    logLevel: 'silent',
    ...overrides,
  };
}

/**
 * Dependencies for unit tests that never touch the database. Any database call fails loudly;
 * tests that need Postgres are integration tests (`*.int.test.ts`).
 */
export function testDeps(): AppDeps {
  const db = new Proxy(
    {},
    {
      get() {
        throw new Error('unit test touched the database');
      },
    },
  ) as AppDeps['db'];
  return { db, logger: createLogger('silent'), livekit: new FakeLiveKit() };
}

/** In-memory stand-in for the LiveKit server, for tests that do not need real media. */
export class FakeLiveKit implements LiveKitGateway {
  readonly rooms = new Map<string, Map<string, string>>();
  readonly removed: Array<{ code: string; identity: string }> = [];

  createRoom(code: string): Promise<void> {
    if (!this.rooms.has(code)) this.rooms.set(code, new Map());
    return Promise.resolve();
  }

  /** Test helper: someone connected to the room. */
  join(code: string, identity: string, name = 'Someone'): void {
    if (!this.rooms.has(code)) this.rooms.set(code, new Map());
    this.rooms.get(code)?.set(identity, name);
  }

  listParticipants(code: string): Promise<LiveParticipant[]> {
    const room = this.rooms.get(code);
    return Promise.resolve(room ? [...room].map(([identity, name]) => ({ identity, name })) : []);
  }

  removeParticipant(code: string, identity: string): Promise<void> {
    this.rooms.get(code)?.delete(identity);
    this.removed.push({ code, identity });
    return Promise.resolve();
  }

  deleteRoom(code: string): Promise<void> {
    this.rooms.delete(code);
    return Promise.resolve();
  }
}
