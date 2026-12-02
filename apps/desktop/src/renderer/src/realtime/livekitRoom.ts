import {
  DisconnectReason,
  MediaDeviceFailure,
  Room,
  RoomEvent,
  Track,
  TrackEvent,
  VideoPresets,
  type Participant,
} from 'livekit-client';
import {
  MediaFailureError,
  type AttachableTrack,
  type MediaDevice,
  type DeviceKind,
  type MediaFailureKind,
  type VideoResolution,
  type ParticipantView,
  type RoomLike,
  type RoomStatusEvent,
} from './types';

/** Events after which the list of participants or their tracks may look different. */
const CHANGE_EVENTS = [
  RoomEvent.ParticipantConnected,
  RoomEvent.ParticipantDisconnected,
  RoomEvent.ParticipantNameChanged,
  RoomEvent.TrackPublished,
  RoomEvent.TrackUnpublished,
  RoomEvent.TrackSubscribed,
  RoomEvent.TrackUnsubscribed,
  RoomEvent.TrackMuted,
  RoomEvent.TrackUnmuted,
  RoomEvent.LocalTrackPublished,
  RoomEvent.LocalTrackUnpublished,
] as const;

/** Why the server disconnected us decides what the person is told. */
export function disconnectEvent(reason: unknown): RoomStatusEvent {
  if (reason === DisconnectReason.PARTICIPANT_REMOVED) return 'removed';
  if (reason === DisconnectReason.ROOM_DELETED) return 'ended';
  return 'disconnected';
}

// The SDK's emitter is typed per event; a loose view is enough for plain listeners.
type AnyListener = (...args: never[]) => void;
interface LooseEmitter {
  on(event: string, listener: AnyListener): unknown;
  off(event: string, listener: AnyListener): unknown;
}

function failureKind(error: unknown): MediaFailureKind {
  switch (MediaDeviceFailure.getFailure(error)) {
    case MediaDeviceFailure.PermissionDenied:
      return 'permission_denied';
    case MediaDeviceFailure.NotFound:
      return 'no_device';
    case MediaDeviceFailure.DeviceInUse:
      return 'device_in_use';
  }
  // Fall back to the browser's own error names.
  switch ((error as { name?: string } | null)?.name) {
    case 'NotAllowedError':
      return 'permission_denied';
    case 'NotFoundError':
      return 'no_device';
    case 'NotReadableError':
      return 'device_in_use';
    default:
      return 'unknown';
  }
}

async function guardDevice(action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch (error) {
    throw new MediaFailureError(failureKind(error));
  }
}

/** Screen shares: 5 to 15 fps, "detail" hint, at most 1080p and about 1.5 Mbps, no audio. */
const SHARE_CAPTURE = {
  audio: false,
  contentHint: 'detail',
  resolution: { width: 1920, height: 1080, frameRate: 15 },
} as const;
const SHARE_PUBLISH = {
  screenShareEncoding: { maxBitrate: 1_500_000, maxFramerate: 15 },
  simulcast: false,
} as const;

const CAMERA_PRESETS = {
  '360p': VideoPresets.h360,
  '720p': VideoPresets.h720,
  '1080p': VideoPresets.h1080,
} as const;

interface SubscribablePublication {
  source?: string;
  setSubscribed(subscribed: boolean): void;
}

function isShareSource(source: string | undefined): boolean {
  return source === Track.Source.ScreenShare || source === Track.Source.ScreenShareAudio;
}

function toView(participant: Participant, isLocal: boolean): ParticipantView {
  const camera = participant.getTrackPublication(Track.Source.Camera);
  const microphone = participant.getTrackPublication(Track.Source.Microphone);
  const share = participant.getTrackPublication(Track.Source.ScreenShare);
  return {
    shareAvailable: !!share,
    // Your own share is never shown back to you (no mirror effect, no extra decoding).
    shareTrack: !isLocal && share?.track ? (share.track as AttachableTrack) : null,
    id: participant.identity,
    name: participant.name || 'Guest',
    isLocal,
    videoTrack: camera?.track && !camera.isMuted ? (camera.track as AttachableTrack) : null,
    // Local audio is never played back, so there is no echo.
    audioTrack:
      !isLocal && microphone?.track && !microphone.isMuted
        ? (microphone.track as AttachableTrack)
        : null,
  };
}

/**
 * The real room. Defaults follow docs/architecture/REALTIME_ARCHITECTURE.md: adaptive stream
 * and dynacast on, camera at most 720p with simulcast, audio with DTX and RED.
 */
export function createLiveKitRoom(): RoomLike {
  const room = new Room({
    adaptiveStream: true,
    dynacast: true,
    videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
    publishDefaults: { dtx: true, red: true, simulcast: true },
  });
  const emitter = room as unknown as LooseEmitter;

  // autoSubscribe is off: audio and camera are subscribed here, a screen share only on request.
  const subscribeUnlessShare = (publication: SubscribablePublication): void => {
    if (isShareSource(publication.source)) return;
    publication.setSubscribed(true);
  };
  const onTrackPublished = (publication: SubscribablePublication) =>
    subscribeUnlessShare(publication);
  const stopAutoSubscribing = () => emitter.off(RoomEvent.TrackPublished, onTrackPublished);

  const listen = (events: readonly string[], handler: () => void): (() => void) => {
    for (const event of events) emitter.on(event, handler);
    return () => {
      for (const event of events) emitter.off(event, handler);
    };
  };

  return {
    connect: async (url, token) => {
      emitter.on(RoomEvent.TrackPublished, onTrackPublished);
      try {
        await room.connect(url, token, { autoSubscribe: false });
      } catch (error) {
        stopAutoSubscribing();
        throw error;
      }
      // Tracks that were already published before this listener could see them.
      for (const participant of room.remoteParticipants.values()) {
        for (const publication of participant.trackPublications.values()) {
          subscribeUnlessShare(publication);
        }
      }
    },
    // disconnect(true) stops every local track (the share included).
    disconnect: async () => {
      stopAutoSubscribing();
      await room.disconnect(true);
    },
    setScreenShareEnabled: (enabled) =>
      guardDevice(() =>
        enabled
          ? room.localParticipant.setScreenShareEnabled(true, SHARE_CAPTURE, SHARE_PUBLISH)
          : room.localParticipant.setScreenShareEnabled(false),
      ),
    setShareSubscribed: (participantId, subscribed) => {
      const publication = room.remoteParticipants
        .get(participantId)
        ?.getTrackPublication(Track.Source.ScreenShare);
      publication?.setSubscribed(subscribed);
    },
    onShareEnded: (listener) => {
      const attached: Array<{ track: LooseEmitter; handler: () => void }> = [];
      const onPublished = (publication: { source?: string; track?: LooseEmitter }) => {
        if (publication.source !== Track.Source.ScreenShare || !publication.track) return;
        publication.track.on(TrackEvent.Ended, listener);
        attached.push({ track: publication.track, handler: listener });
      };
      emitter.on(RoomEvent.LocalTrackPublished, onPublished);
      return () => {
        emitter.off(RoomEvent.LocalTrackPublished, onPublished);
        for (const { track, handler } of attached) track.off(TrackEvent.Ended, handler);
      };
    },
    switchDevice: (kind: DeviceKind, deviceId: string) =>
      guardDevice(async () => {
        const ok = await room.switchActiveDevice(kind, deviceId, true);
        if (!ok) throw new MediaFailureError('unknown');
      }),
    setVideoResolution: (resolution: VideoResolution, restartCamera: boolean) =>
      guardDevice(async () => {
        const preset = CAMERA_PRESETS[resolution];
        // Used the next time the camera starts: capture size and the top publish encoding.
        // Simulcast stays on, the SDK derives the lower layers from the capture size.
        room.options.videoCaptureDefaults = {
          ...room.options.videoCaptureDefaults,
          resolution: preset.resolution,
        };
        room.options.publishDefaults = {
          ...room.options.publishDefaults,
          videoEncoding: preset.encoding,
        };
        if (restartCamera) {
          await room.localParticipant.setCameraEnabled(false);
          await room.localParticipant.setCameraEnabled(true);
        }
      }),
    setMicrophoneEnabled: (enabled) =>
      guardDevice(() => room.localParticipant.setMicrophoneEnabled(enabled)),
    setCameraEnabled: (enabled) =>
      guardDevice(() => room.localParticipant.setCameraEnabled(enabled)),
    snapshotParticipants: () => [
      toView(room.localParticipant, true),
      ...[...room.remoteParticipants.values()].map((participant) => toView(participant, false)),
    ],
    onChange: (listener) => listen(CHANGE_EVENTS, listener),
    onStatus: (listener) => {
      const reconnecting = () => listener('reconnecting');
      const reconnected = () => listener('reconnected');
      const disconnected = (reason?: unknown) => listener(disconnectEvent(reason));
      emitter.on(RoomEvent.Reconnecting, reconnecting);
      emitter.on(RoomEvent.Reconnected, reconnected);
      emitter.on(RoomEvent.Disconnected, disconnected);
      return () => {
        emitter.off(RoomEvent.Reconnecting, reconnecting);
        emitter.off(RoomEvent.Reconnected, reconnected);
        emitter.off(RoomEvent.Disconnected, disconnected);
      };
    },
    // A microphone or camera track that ends by itself (unplugged, or taken by another app).
    onDeviceEnded: (listener) => {
      const attached: Array<{ track: LooseEmitter; handler: () => void }> = [];
      const onPublished = (publication: { source?: string; track?: LooseEmitter }) => {
        const device: MediaDevice | null =
          publication.source === Track.Source.Microphone
            ? 'microphone'
            : publication.source === Track.Source.Camera
              ? 'camera'
              : null;
        if (!device || !publication.track) return;
        const handler = () => listener(device);
        publication.track.on(TrackEvent.Ended, handler);
        attached.push({ track: publication.track, handler });
      };
      emitter.on(RoomEvent.LocalTrackPublished, onPublished);
      return () => {
        emitter.off(RoomEvent.LocalTrackPublished, onPublished);
        for (const { track, handler } of attached) track.off(TrackEvent.Ended, handler);
      };
    },
  };
}
