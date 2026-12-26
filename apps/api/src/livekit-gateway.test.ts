import type * as LiveKitServer from 'livekit-server-sdk';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from './config';

let current: { permission?: Record<string, unknown>; tracks?: Record<string, unknown>[] } = {};
const mutePublishedTrack = vi.fn<(...args: unknown[]) => Promise<void>>(() => Promise.resolve());
const updateParticipant = vi.fn<(...args: unknown[]) => Promise<void>>(() => Promise.resolve());
vi.mock('livekit-server-sdk', async (importOriginal) => {
  const original = await importOriginal<typeof LiveKitServer>();
  class FakeClient {
    getParticipant = () =>
      Promise.resolve({
        identity: 'guest:1',
        permission: current.permission && {
          canPublish: true,
          canPublishSources: [],
          ...current.permission,
        },
        tracks: current.tracks ?? [],
      });
    mutePublishedTrack = mutePublishedTrack;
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

  it('keeps the camera off when the share permission changes', async () => {
    current = { permission: { canPublishData: true, canPublishSources: [2, 3] } };
    await createLiveKitGateway(config()).setScreenSharePermission('room', 'user:1', true);
    expect(lastPermission()['canPublishSources']).not.toContain(1);
  });

  it('removes only the camera from an all-sources permission', async () => {
    current = { permission: { canPublishData: true, canPublishSources: [] } };
    await createLiveKitGateway(config()).setCameraPermission('room', 'user:1', false);
    const sources = lastPermission()['canPublishSources'] as number[];
    expect(sources).not.toContain(1);
    expect(sources).toContain(2);
  });

  it('changes only data publishing and keeps the share sources', async () => {
    current = { permission: { canPublishData: true, canPublishSources: [1, 2] } };
    await createLiveKitGateway(config()).setDataPublishPermission('room', 'guest:1', false);
    expect(lastPermission()).toMatchObject({ canPublishData: false, canPublishSources: [1, 2] });
  });
});

describe('LiveKit gateway microphone permission', () => {
  it('removes only the microphone from an all-sources permission', async () => {
    current = { permission: { canPublishData: true, canPublishSources: [] } };
    await createLiveKitGateway(config()).setMicrophonePermission('room', 'user:1', false);
    const sources = lastPermission()['canPublishSources'] as number[];
    expect(sources).not.toContain(2);
    expect(sources).toEqual(expect.arrayContaining([1, 3]));
    expect(lastPermission()['canPublishData']).toBe(true);
  });

  it('gives the microphone back and keeps the camera off', async () => {
    current = { permission: { canPublishData: true, canPublishSources: [3] } };
    await createLiveKitGateway(config()).setMicrophonePermission('room', 'user:1', true);
    const sources = lastPermission()['canPublishSources'] as number[];
    expect(sources).toContain(2);
    expect(sources).toContain(3);
    expect(sources).not.toContain(1);
  });

  it('keeps the microphone off when the camera or share permission changes', async () => {
    current = { permission: { canPublishData: true, canPublishSources: [1, 3] } };
    await createLiveKitGateway(config()).setCameraPermission('room', 'user:1', true);
    expect(lastPermission()['canPublishSources']).not.toContain(2);
    await createLiveKitGateway(config()).setScreenSharePermission('room', 'user:1', true);
    expect(lastPermission()['canPublishSources']).not.toContain(2);
  });

  it('mutes a running microphone when the permission is taken away, never unmutes', async () => {
    mutePublishedTrack.mockClear();
    current = {
      permission: { canPublishData: true, canPublishSources: [] },
      tracks: [
        { sid: 'm1', source: 2, muted: false },
        { sid: 'm2', source: 2, muted: true },
        { sid: 'c1', source: 1, muted: false },
      ],
    };
    await createLiveKitGateway(config()).setMicrophonePermission('room', 'guest:1', false);
    expect(mutePublishedTrack.mock.calls.map((call) => [call[2], call[3]])).toEqual([['m1', true]]);
    mutePublishedTrack.mockClear();
    await createLiveKitGateway(config()).setMicrophonePermission('room', 'guest:1', true);
    expect(mutePublishedTrack).not.toHaveBeenCalled();
  });
});

describe('LiveKit gateway with nothing left to publish', () => {
  const nothing = { canPublish: false, canPublishSources: [] };

  it('switches publishing off instead of sending an empty list, which means everything', async () => {
    current = { permission: { canPublishData: true, canPublishSources: [3, 4] } };
    await createLiveKitGateway(config()).setScreenSharePermission('room', 'guest:1', false);
    expect(lastPermission()).toMatchObject({ ...nothing, canPublishData: true });
  });

  it('gives back only what is allowed again, and the chat change keeps it off', async () => {
    current = { permission: { canPublishData: true, ...nothing } };
    const gateway = createLiveKitGateway(config());
    await gateway.setDataPublishPermission('room', 'guest:1', false);
    expect(lastPermission()).toMatchObject({ ...nothing, canPublishData: false });
    await gateway.setScreenSharePermission('room', 'guest:1', true);
    expect(lastPermission()).toMatchObject({ canPublish: true, canPublishSources: [3, 4] });
  });

  it('sets microphone and camera together, and writes nothing when they already match', async () => {
    const gateway = createLiveKitGateway(config());
    updateParticipant.mockClear();
    current = { permission: { canPublishData: true, canPublishSources: [2, 3, 4] } };
    await gateway.setMediaPermissions('room', 'guest:1', { mic: true, camera: false });
    expect(updateParticipant).not.toHaveBeenCalled();
    await gateway.setMediaPermissions('room', 'guest:1', { mic: false, camera: true });
    const sources = lastPermission()['canPublishSources'] as number[];
    expect([...sources].sort()).toEqual([1, 3, 4]);
  });
});
