import type * as LiveKitServer from 'livekit-server-sdk';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from './config';

let current: { permission?: Record<string, unknown> } = {};
const updateParticipant = vi.fn<(...args: unknown[]) => Promise<void>>(() => Promise.resolve());
vi.mock('livekit-server-sdk', async (importOriginal) => {
  const original = await importOriginal<typeof LiveKitServer>();
  class FakeClient {
    getParticipant = () => Promise.resolve({ permission: current.permission });
    updateParticipant = updateParticipant;
  }
  return { ...original, RoomServiceClient: FakeClient };
});

const { createLiveKitGateway } = await import('./livekit-gateway');

const config = () =>
  loadConfig({
    DATABASE_URL: 'postgres://u:p@localhost:5432/db',
    JWT_SECRET: 'j'.repeat(40),
    LIVEKIT_URL: 'ws://localhost:7880',
    LIVEKIT_API_KEY: 'devkey',
    LIVEKIT_API_SECRET: 'x'.repeat(40),
  });
const lastPermission = () => updateParticipant.mock.calls.at(-1)?.[3] as Record<string, unknown>;

describe('LiveKit gateway permission updates', () => {
  it.each([true, false])('keeps data publishing on when share is allowed=%s', async (allowed) => {
    current = { permission: { canPublishData: true } };
    await createLiveKitGateway(config()).setScreenSharePermission('room', 'user:1', allowed);
    expect(lastPermission()['canPublishData']).toBe(true);
  });

  it('keeps data publishing off for someone the owner silenced, and defaults to off', async () => {
    current = { permission: { canPublishData: false } };
    await createLiveKitGateway(config()).setScreenSharePermission('room', 'guest:1', true);
    expect(lastPermission()['canPublishData']).toBe(false);
    current = {}; // unknown permission: no data rights
    await createLiveKitGateway(config()).setScreenSharePermission('room', 'guest:1', true);
    expect(lastPermission()['canPublishData']).toBe(false);
  });

  it('changes only data publishing and keeps the share sources', async () => {
    current = { permission: { canPublishData: true, canPublishSources: [1, 2] } };
    await createLiveKitGateway(config()).setDataPublishPermission('room', 'guest:1', false);
    expect(lastPermission()).toMatchObject({ canPublishData: false, canPublishSources: [1, 2] });
  });
});
