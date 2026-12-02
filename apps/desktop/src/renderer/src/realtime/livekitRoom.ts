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
  type MediaFailureKind,
  type ParticipantView,
  type RoomLike,
  type RoomStatusEvent,
} from './types';

/** Events after which the list of participants or their tracks may look different. */
const CHANGE_EVENTS = [
  RoomEvent.ParticipantConnected,
  RoomEvent.ParticipantDisconnected,
  RoomEvent.ParticipantNameChanged,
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

function toView(participant: Participant, isLocal: boolean): ParticipantView {
  const camera = participant.getTrackPublication(Track.Source.Camera);
  const microphone = participant.getTrackPublication(Track.Source.Microphone);
  return {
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

  const listen = (events: readonly string[], handler: () => void): (() => void) => {
    for (const event of events) emitter.on(event, handler);
    return () => {
      for (const event of events) emitter.off(event, handler);
    };
  };

  return {
    connect: (url, token) => room.connect(url, token),
    // disconnect(true) stops every local track.
    disconnect: async () => {
      await room.disconnect(true);
    },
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
