import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaFailureError } from './types';

// A stand-in for the SDK that records how the room is built and which events are listened to.
vi.mock('livekit-client', () => {
  class MockRoom {
    static last: MockRoom;
    options: Record<string, unknown>;
    switchActiveDevice = vi.fn<(kind: string, id: string, exact?: boolean) => Promise<boolean>>(
      async () => true,
    );
    listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    localParticipant: Record<string, unknown> = {
      identity: 'local-id',
      name: 'Me',
      getTrackPublication: () => undefined,
      setMicrophoneEnabled: vi.fn(async () => undefined),
      setCameraEnabled: vi.fn(async () => undefined),
      setScreenShareEnabled: vi.fn(async () => undefined),
    };
    remoteParticipants = new Map<string, unknown>();
    activeSpeakers: { identity: string }[] = [];
    connect = vi.fn<(url: string, token: string, options: unknown) => Promise<void>>(
      async () => undefined,
    );
    disconnect = vi.fn(async () => undefined);
    constructor(options: Record<string, unknown>) {
      this.options = options;
      MockRoom.last = this;
    }
    on(event: string, listener: (...args: unknown[]) => void) {
      const set = this.listeners.get(event) ?? new Set();
      set.add(listener);
      this.listeners.set(event, set);
    }
    off(event: string, listener: (...args: unknown[]) => void) {
      this.listeners.get(event)?.delete(listener);
    }
    emit(event: string, ...args: unknown[]) {
      for (const listener of [...(this.listeners.get(event) ?? [])]) listener(...args);
    }
  }
  return {
    Room: MockRoom,
    RoomEvent: {
      ParticipantConnected: 'participantConnected',
      ParticipantDisconnected: 'participantDisconnected',
      ParticipantNameChanged: 'participantNameChanged',
      TrackSubscribed: 'trackSubscribed',
      TrackUnsubscribed: 'trackUnsubscribed',
      TrackMuted: 'trackMuted',
      TrackUnmuted: 'trackUnmuted',
      LocalTrackPublished: 'localTrackPublished',
      LocalTrackUnpublished: 'localTrackUnpublished',
      TrackPublished: 'trackPublished',
      TrackUnpublished: 'trackUnpublished',
      Reconnecting: 'reconnecting',
      Reconnected: 'reconnected',
      Disconnected: 'disconnected',
    },
    Track: {
      Source: {
        Camera: 'camera',
        Microphone: 'microphone',
        ScreenShare: 'screen_share',
        ScreenShareAudio: 'screen_share_audio',
      },
    },
    TrackEvent: { Ended: 'ended' },
    VideoQuality: { LOW: 0, MEDIUM: 1, HIGH: 2 },
    VideoPreset: class {
      constructor(
        public width: number,
        public height: number,
        public maxBitrate: number,
        public maxFramerate: number,
      ) {}
    },
    DisconnectReason: { PARTICIPANT_REMOVED: 'REMOVED', ROOM_DELETED: 'DELETED' },
    VideoPresets: {
      h360: {
        resolution: { width: 640, height: 360, frameRate: 20 },
        encoding: { maxBitrate: 500_000 },
      },
      h720: {
        resolution: { width: 1280, height: 720, frameRate: 30 },
        encoding: { maxBitrate: 1_700_000 },
      },
      h1080: {
        resolution: { width: 1920, height: 1080, frameRate: 30 },
        encoding: { maxBitrate: 3_000_000 },
      },
    },
    MediaDeviceFailure: {
      PermissionDenied: 'PermissionDenied',
      NotFound: 'NotFound',
      DeviceInUse: 'DeviceInUse',
      Other: 'Other',
      getFailure: (error: { failure?: string } | null) => error?.failure,
    },
  };
});

import { Room } from 'livekit-client';
import { cameraAllowed, createLiveKitRoom, micAllowed } from './livekitRoom';

type MockRoomType = {
  options: Record<string, unknown>;
  listeners: Map<string, Set<() => void>>;
  localParticipant: Record<string, ReturnType<typeof vi.fn>> & Record<string, unknown>;
  remoteParticipants: Map<string, unknown>;
  activeSpeakers: { identity: string }[];
  disconnect: ReturnType<typeof vi.fn>;
  switchActiveDevice: ReturnType<typeof vi.fn>;
  connect: ReturnType<typeof vi.fn>;
  emit(event: string, ...args: unknown[]): void;
};
const mockRoom = () => (Room as unknown as { last: MockRoomType }).last;

const track = () => ({ attach: vi.fn(), detach: vi.fn() });
const participant = (
  identity: string,
  name: string | undefined,
  publications: Record<string, { track?: unknown; isMuted: boolean; setSubscribed?: () => void }>,
) => ({
  identity,
  name,
  getTrackPublication: (source: string) => publications[source],
});

beforeEach(() => {
  createLiveKitRoom();
});

describe('createLiveKitRoom', () => {
  it('uses the documented media defaults', () => {
    expect(mockRoom().options).toEqual({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: { resolution: { width: 1280, height: 720, frameRate: 30 } },
      publishDefaults: { dtx: true, red: true, simulcast: true },
    });
  });

  it('stops every local track when leaving', async () => {
    const room = createLiveKitRoom();
    await room.disconnect();
    expect(mockRoom().disconnect).toHaveBeenCalledWith(true);
  });

  it.each([
    ['PermissionDenied', 'permission_denied'],
    ['NotFound', 'no_device'],
    ['DeviceInUse', 'device_in_use'],
  ])('maps the SDK failure %s to %s', async (failure, kind) => {
    const room = createLiveKitRoom();
    mockRoom().localParticipant['setMicrophoneEnabled'] = vi.fn(async () => {
      throw { failure };
    });
    const error = await room.setMicrophoneEnabled(true).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MediaFailureError);
    expect((error as MediaFailureError).kind).toBe(kind);
  });

  it.each([
    ['NotAllowedError', 'permission_denied'],
    ['NotFoundError', 'no_device'],
    ['NotReadableError', 'device_in_use'],
    ['SomethingElse', 'unknown'],
  ])('falls back to the browser error name %s', async (name, kind) => {
    const room = createLiveKitRoom();
    mockRoom().localParticipant['setCameraEnabled'] = vi.fn(async () => {
      throw { name };
    });
    const error = await room.setCameraEnabled(true).catch((e: unknown) => e);
    expect((error as MediaFailureError).kind).toBe(kind);
  });

  it('listens to every event that can change the participant list, and stops on unsubscribe', () => {
    const room = createLiveKitRoom();
    const listener = vi.fn();
    const unsubscribe = room.onChange(listener);
    const events = [
      'participantConnected',
      'participantDisconnected',
      'participantNameChanged',
      'trackPublished',
      'trackUnpublished',
      'trackSubscribed',
      'trackUnsubscribed',
      'trackMuted',
      'trackUnmuted',
      'localTrackPublished',
      'localTrackUnpublished',
    ];
    for (const event of events) mockRoom().emit(event);
    expect(listener).toHaveBeenCalledTimes(events.length);
    unsubscribe();
    for (const event of events) mockRoom().emit(event);
    expect(listener).toHaveBeenCalledTimes(events.length);
    for (const set of mockRoom().listeners.values()) expect(set.size).toBe(0);
  });

  it('reports reconnecting, reconnected and disconnected', () => {
    const room = createLiveKitRoom();
    const seen: string[] = [];
    const unsubscribe = room.onStatus((event) => seen.push(event));
    mockRoom().emit('reconnecting');
    mockRoom().emit('reconnected');
    mockRoom().emit('disconnected');
    expect(seen).toEqual(['reconnecting', 'reconnected', 'disconnected']);
    unsubscribe();
    mockRoom().emit('reconnecting');
    expect(seen).toHaveLength(3);
  });

  it('tells apart being removed by the owner and the room being ended', () => {
    const room = createLiveKitRoom();
    const seen: string[] = [];
    room.onStatus((event) => seen.push(event));
    mockRoom().emit('disconnected', 'REMOVED');
    mockRoom().emit('disconnected', 'DELETED');
    mockRoom().emit('disconnected', 'SOMETHING_ELSE');
    expect(seen).toEqual(['removed', 'ended', 'disconnected']);
  });

  it('reports a microphone or camera track that ends by itself, and stops listening on unsubscribe', () => {
    const room = createLiveKitRoom();
    const seen: string[] = [];
    const unsubscribe = room.onDeviceEnded((device) => seen.push(device));

    const emitters = () => {
      const handlers = new Set<() => void>();
      return {
        handlers,
        on: (_event: string, handler: () => void) => handlers.add(handler),
        off: (_event: string, handler: () => void) => handlers.delete(handler),
        end: () => handlers.forEach((handler) => handler()),
      };
    };
    const mic = emitters();
    const camera = emitters();
    const screen = emitters();
    mockRoom().emit('localTrackPublished', { source: 'microphone', track: mic });
    mockRoom().emit('localTrackPublished', { source: 'camera', track: camera });
    mockRoom().emit('localTrackPublished', { source: 'screen_share', track: screen });
    mockRoom().emit('localTrackPublished', { source: 'camera' }); // no track yet: ignored

    mic.end();
    camera.end();
    screen.end(); // not a device we report
    expect(seen).toEqual(['microphone', 'camera']);
    expect(screen.handlers.size).toBe(0);

    unsubscribe();
    expect(mic.handlers.size).toBe(0);
    expect(camera.handlers.size).toBe(0);
    mockRoom().emit('localTrackPublished', { source: 'microphone', track: mic });
    expect(mic.handlers.size).toBe(0);
  });

  it('detaches the ended handler when the local track is unpublished', () => {
    const room = createLiveKitRoom();
    room.onDeviceEnded(() => undefined);
    const handlers = new Set<() => void>();
    const track = {
      on: (_e: string, h: () => void) => handlers.add(h),
      off: (_e: string, h: () => void) => handlers.delete(h),
    };
    const publication = { source: 'microphone', track };
    mockRoom().emit('localTrackPublished', publication);
    expect(handlers.size).toBe(1);
    mockRoom().emit('localTrackUnpublished', publication);
    expect(handlers.size).toBe(0);
  });

  it('recognises the media server refusing a full room', async () => {
    const { isRoomFull } = await import('./livekitRoom');
    expect(isRoomFull({ status: 503 })).toBe(true);
    expect(isRoomFull({ message: 'room has exceeded its max participants' })).toBe(true);
    expect(isRoomFull(new Error('network'))).toBe(false);
  });

  it('builds views: you first, video only when it is on, audio only for others', () => {
    const room = createLiveKitRoom();
    const localVideo = track();
    const remoteVideo = track();
    const remoteAudio = track();
    const localAudio = track();
    Object.assign(mockRoom().localParticipant, {
      identity: 'me',
      name: 'Rahul',
      getTrackPublication: (source: string) =>
        source === 'camera'
          ? { track: localVideo, isMuted: false }
          : source === 'microphone'
            ? { track: localAudio, isMuted: false }
            : undefined,
    });
    mockRoom().remoteParticipants.set(
      'sam',
      participant('sam', 'Sam', {
        camera: { track: remoteVideo, isMuted: false },
        microphone: { track: remoteAudio, isMuted: false },
      }),
    );
    mockRoom().remoteParticipants.set(
      'kim',
      participant('kim', undefined, { camera: { track: track(), isMuted: true } }),
    );

    Object.assign(mockRoom().remoteParticipants.get('kim') as object, {
      connectionQuality: 'lost',
    });
    const [me, sam, kim] = room.snapshotParticipants();
    expect(kim).toMatchObject({ connectionLost: true });
    expect(sam).toMatchObject({ connectionLost: false });
    expect(me).toMatchObject({ connectionLost: false });
    expect(me).toMatchObject({ id: 'me', name: 'Rahul', isLocal: true, audioTrack: null });
    expect(me?.videoTrack).toBe(localVideo);
    expect(sam).toMatchObject({ id: 'sam', name: 'Sam', isLocal: false });
    expect(sam?.videoTrack).toBe(remoteVideo);
    expect(sam?.audioTrack).toBe(remoteAudio);
    expect(kim).toMatchObject({ name: 'Guest', videoTrack: null, audioTrack: null });
  });
  it('connects without auto-subscribe and subscribes to audio and camera but not to shares', async () => {
    const room = createLiveKitRoom();
    const pub = (source: string) => ({ source, setSubscribed: vi.fn() });
    const existing = [pub('microphone'), pub('screen_share')];
    mockRoom().remoteParticipants.set('sam', {
      identity: 'sam',
      trackPublications: new Map(existing.map((p, i) => [String(i), p])),
    });
    await room.connect('ws://x', 'jwt');
    expect(mockRoom().connect).toHaveBeenCalledWith('ws://x', 'jwt', { autoSubscribe: false });
    expect(existing[0]?.setSubscribed).toHaveBeenCalledWith(true);
    expect(existing[1]?.setSubscribed).not.toHaveBeenCalled();

    const camera = pub('camera');
    const share = pub('screen_share');
    const shareAudio = pub('screen_share_audio');
    for (const p of [camera, share, shareAudio]) mockRoom().emit('trackPublished', p);
    expect(camera.setSubscribed).toHaveBeenCalledWith(true);
    expect(share.setSubscribed).not.toHaveBeenCalled();
    expect(shareAudio.setSubscribed).not.toHaveBeenCalled();

    await room.disconnect();
    const later = pub('camera');
    mockRoom().emit('trackPublished', later);
    expect(later.setSubscribed).not.toHaveBeenCalled();
  });

  it('shares the screen at detail quality, 15 fps, 1080p, 1.5 Mbps with computer sound by default', async () => {
    const room = createLiveKitRoom();
    await room.setScreenShareEnabled(true);
    expect(mockRoom().localParticipant['setScreenShareEnabled']).toHaveBeenCalledWith(
      true,
      {
        audio: { restrictOwnAudio: true },
        contentHint: 'detail',
        resolution: { width: 1920, height: 1080, frameRate: 15 },
      },
      {
        screenShareEncoding: { maxBitrate: 1_500_000, maxFramerate: 15 },
        screenShareSimulcastLayers: [
          expect.objectContaining({ width: 960, height: 540, maxBitrate: 375_000 }),
        ],
        simulcast: true,
      },
    );
    await room.setScreenShareEnabled(false);
    expect(mockRoom().localParticipant['setScreenShareEnabled']).toHaveBeenLastCalledWith(false);
  });

  it('applies a chosen screen quality to the next share and a camera quality to the defaults', async () => {
    const room = createLiveKitRoom();
    await room.setScreenQuality?.('p1080f60', false);
    await room.setScreenShareEnabled(true);
    expect(mockRoom().localParticipant['setScreenShareEnabled']).toHaveBeenCalledWith(
      true,
      expect.objectContaining({ resolution: { width: 1920, height: 1080, frameRate: 60 } }),
      expect.objectContaining({
        screenShareEncoding: { maxBitrate: 6_000_000, maxFramerate: 60 },
      }),
    );
    await room.setCameraQuality?.('low', false);
    expect(mockRoom().options['videoCaptureDefaults']).toMatchObject({
      resolution: { width: 320, height: 180, frameRate: 15 },
    });
    await room.setCameraQuality?.('auto', false);
    expect(mockRoom().options['videoCaptureDefaults']).toMatchObject({
      resolution: { width: 1280, height: 720, frameRate: 30 },
    });
  });

  it('asks the server for a remote layer through the publication', () => {
    const room = createLiveKitRoom();
    const setVideoQuality = vi.fn();
    mockRoom().remoteParticipants.set('sam', {
      identity: 'sam',
      getTrackPublication: (source: string) =>
        source === 'screen_share' ? { setVideoQuality } : undefined,
    });
    room.setViewerQuality?.('sam', 'screen', 'low');
    expect(setVideoQuality).toHaveBeenCalledWith(0);
    room.setViewerQuality?.('sam', 'camera', 'low');
    expect(setVideoQuality).toHaveBeenCalledTimes(1);
  });

  it('shares without computer sound when the person switched it off', async () => {
    const room = createLiveKitRoom();
    await room.setScreenShareEnabled(true, false);
    expect(mockRoom().localParticipant['setScreenShareEnabled']).toHaveBeenCalledWith(
      true,
      expect.objectContaining({ audio: false }),
      expect.anything(),
    );
  });

  it('subscribes to and drops one remote share, and shows tracks only for remote shares', () => {
    const room = createLiveKitRoom();
    const shareTrack = track();
    const setSubscribed = vi.fn();
    mockRoom().remoteParticipants.set(
      'sam',
      participant('sam', 'Sam', {
        screen_share: { track: shareTrack, isMuted: false, setSubscribed },
      }),
    );
    mockRoom().remoteParticipants.set(
      'kim',
      participant('kim', 'Kim', { screen_share: { isMuted: false } }),
    );
    Object.assign(mockRoom().localParticipant, {
      getTrackPublication: (source: string) =>
        source === 'screen_share' ? { track: track(), isMuted: false } : undefined,
    });
    room.setShareSubscribed('sam', true);
    room.setShareSubscribed('sam', false);
    room.setShareSubscribed('nobody', true); // unknown id: ignored
    expect(setSubscribed.mock.calls).toEqual([[true], [false]]);

    const [me, sam, kim] = room.snapshotParticipants();
    expect(me).toMatchObject({ shareAvailable: true, shareTrack: null });
    expect(sam?.shareTrack).toBe(shareTrack);
    expect(kim).toMatchObject({ shareAvailable: true, shareTrack: null });
  });

  it('subscribes to a share sound that appears after the viewer started watching, only for that person', async () => {
    const room = createLiveKitRoom();
    await room.connect('ws://x', 'jwt');
    room.setShareSubscribed('sam', true);

    const watchedSound = { source: 'screen_share_audio', setSubscribed: vi.fn() };
    const otherSound = { source: 'screen_share_audio', setSubscribed: vi.fn() };
    mockRoom().emit('trackPublished', watchedSound, { identity: 'sam' });
    mockRoom().emit('trackPublished', otherSound, { identity: 'kim' });
    expect(watchedSound.setSubscribed).toHaveBeenCalledWith(true);
    expect(otherSound.setSubscribed).not.toHaveBeenCalled();

    room.setShareSubscribed('sam', false);
    const afterStop = { source: 'screen_share_audio', setSubscribed: vi.fn() };
    mockRoom().emit('trackPublished', afterStop, { identity: 'sam' });
    expect(afterStop.setSubscribed).not.toHaveBeenCalled();
  });

  it('reports your own share ending by itself, and stops listening on unsubscribe', () => {
    const room = createLiveKitRoom();
    const ended = vi.fn();
    const unsubscribe = room.onShareEnded(ended);
    const handlers = new Set<() => void>();
    const screen = {
      on: (_e: string, h: () => void) => handlers.add(h),
      off: (_e: string, h: () => void) => handlers.delete(h),
    };
    mockRoom().emit('localTrackPublished', { source: 'screen_share', track: screen });
    mockRoom().emit('localTrackPublished', { source: 'camera', track: screen });
    expect(handlers.size).toBe(1);
    handlers.forEach((h) => h());
    expect(ended).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(handlers.size).toBe(0);
  });

  it('switches the active device exactly, and maps a refusal to a failure', async () => {
    const room = createLiveKitRoom();
    await room.switchDevice('videoinput', 'cam1');
    expect(mockRoom().switchActiveDevice).toHaveBeenCalledWith('videoinput', 'cam1', true);
    mockRoom().switchActiveDevice.mockResolvedValueOnce(false);
    await expect(room.switchDevice('audiooutput', 'x')).rejects.toBeInstanceOf(MediaFailureError);
  });

  it('sets capture and encoding for a resolution, restarting the camera only when asked', async () => {
    const room = createLiveKitRoom();
    await room.setVideoResolution('1080p', false);
    expect(mockRoom().options['videoCaptureDefaults']).toEqual({
      resolution: { width: 1920, height: 1080, frameRate: 30 },
    });
    expect(mockRoom().options['publishDefaults']).toMatchObject({
      simulcast: true,
      videoEncoding: { maxBitrate: 3_000_000 },
    });
    expect(mockRoom().localParticipant['setCameraEnabled']).not.toHaveBeenCalled();
    await room.setVideoResolution('360p', true);
    expect(mockRoom().localParticipant['setCameraEnabled']).toHaveBeenNthCalledWith(1, false);
    expect(mockRoom().localParticipant['setCameraEnabled']).toHaveBeenNthCalledWith(2, true);
  });
});

describe('source permissions', () => {
  const perm = (canPublish: boolean, canPublishSources: number[]) => ({
    canPublish,
    canPublishSources,
  });
  it('reads the microphone (2) and camera (1) rights apart', () => {
    expect(micAllowed(perm(true, [1, 3]))).toBe(false);
    expect(cameraAllowed(perm(true, [1, 3]))).toBe(true);
    expect(micAllowed(perm(true, [2, 3]))).toBe(true);
    expect(cameraAllowed(perm(true, [2, 3]))).toBe(false);
  });
  it('treats an empty list or unknown permissions as allowed, and no publishing as blocked', () => {
    expect(micAllowed(perm(true, []))).toBe(true);
    expect(micAllowed(undefined)).toBe(true);
    expect(micAllowed(perm(false, []))).toBe(false);
  });
});
