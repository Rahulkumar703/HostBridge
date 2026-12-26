import type { AppDeps } from './app';
import type { AppConfig } from './config';
import type { LiveKitGateway, LiveParticipant, ShareState } from './livekit-gateway';
import { createLogger } from './logger';

/** Configuration for tests only. Secrets are throwaway values, never real ones. */
export const TEST_SECRET = 'unit-test-secret-not-real-0123456789abcdef';
export const TEST_JWT_SECRET = 'unit-test-jwt-secret-not-real-0123456789abcdef';

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    env: 'dev',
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

  /** People forbidden to share, and people sharing, per room (what the real server keeps). */
  readonly noShare = new Set<string>();
  readonly sharing = new Set<string>();
  readonly permissionChanges: Array<{ code: string; identity: string; allowed: boolean }> = [];

  /** Test helper: someone starts a share (refused if their permission was revoked). */
  startShare(code: string, identity: string): boolean {
    if (this.noShare.has(`${code}/${identity}`)) return false;
    this.sharing.add(`${code}/${identity}`);
    return true;
  }

  stopShare(code: string, identity: string): void {
    this.sharing.delete(`${code}/${identity}`);
  }

  listShareStates(code: string): Promise<ShareState[]> {
    const room = this.rooms.get(code);
    return Promise.resolve(
      room
        ? [...room.keys()].map((identity) => ({
            identity,
            sharing: this.sharing.has(`${code}/${identity}`),
            canShare: !this.noShare.has(`${code}/${identity}`),
          }))
        : [],
    );
  }

  setScreenSharePermission(code: string, identity: string, allowed: boolean): Promise<void> {
    this.permissionChanges.push({ code, identity, allowed });
    if (allowed) this.noShare.delete(`${code}/${identity}`);
    else {
      this.noShare.add(`${code}/${identity}`);
      this.sharing.delete(`${code}/${identity}`);
    }
    return Promise.resolve();
  }

  /** People whose data publishing was switched off, as `code/identity`. */
  readonly noData = new Set<string>();
  readonly metadata = new Map<string, string>();
  metadataWrites = 0;

  getRoomMetadata(code: string): Promise<string> {
    return Promise.resolve(this.metadata.get(code) ?? '');
  }

  setRoomMetadata(code: string, metadata: string): Promise<void> {
    this.metadataWrites += 1;
    this.metadata.set(code, metadata);
    return Promise.resolve();
  }

  setDataPublishPermission(code: string, identity: string, allowed: boolean): Promise<void> {
    if (allowed) this.noData.delete(`${code}/${identity}`);
    else this.noData.add(`${code}/${identity}`);
    return Promise.resolve();
  }

  /** People without microphone or camera rights, as `code/identity`. */
  readonly noMic = new Set<string>();
  readonly noCamera = new Set<string>();

  setMicrophonePermission(code: string, identity: string, allowed: boolean): Promise<void> {
    if (allowed) this.noMic.delete(`${code}/${identity}`);
    else this.noMic.add(`${code}/${identity}`);
    return Promise.resolve();
  }

  setCameraPermission(code: string, identity: string, allowed: boolean): Promise<void> {
    if (allowed) this.noCamera.delete(`${code}/${identity}`);
    else this.noCamera.add(`${code}/${identity}`);
    return Promise.resolve();
  }

  async setMediaPermissions(
    code: string,
    identity: string,
    rights: { mic: boolean; camera: boolean },
  ): Promise<void> {
    await this.setMicrophonePermission(code, identity, rights.mic);
    await this.setCameraPermission(code, identity, rights.camera);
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
