import {
  DisconnectReason,
  MediaDeviceFailure,
  Room,
  RoomEvent,
  Track,
  TrackEvent,
  VideoPreset,
  VideoPresets,
  type LocalVideoTrack,
  type Participant,
  type RemoteTrackPublication,
} from 'livekit-client';
import type { CameraQuality, ViewerQuality } from '@hostbridge/shared';
import {
  cameraCapture,
  cameraEncoding,
  screenCapture,
  screenEncoding,
  screenLowerLayer,
  toVideoQuality,
  DEFAULT_SCREEN_CHOICE,
  type ScreenChoice,
  type TileSource,
} from './videoQuality';
import { errorData, log } from '../log';
import {
  MediaFailureError,
  RoomFullError,
  type AttachableTrack,
  type MediaDevice,
  type DeviceKind,
  type MediaFailureKind,
  type VideoResolution,
  type ParticipantView,
  type LocalMedia,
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
  RoomEvent.ConnectionQualityChanged,
  // The host can turn cameras or microphones off for you (canPublishSources loses the source).
  RoomEvent.ParticipantPermissionsChanged,
  // Picks which voices get subtitles (the loudest speakers).
  RoomEvent.ActiveSpeakersChanged,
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

/** LiveKit refuses a join to a room at its participant limit (HTTP 503, "max participants"). */
export function isRoomFull(error: unknown): boolean {
  const e = error as { status?: number; context?: { status?: number }; message?: string } | null;
  const status = e?.status ?? e?.context?.status;
  return status === 503 || /max(imum)? participants|room is full|exceeded/i.test(e?.message ?? '');
}

interface PubLike {
  source?: string;
  track?: LooseEmitter;
}
interface Attached {
  publication: PubLike;
  track: LooseEmitter;
  handler: () => void;
}

/** Removes the Ended handlers of one publication (or of all when none is given). */
function detachFor(attached: Attached[], publication?: PubLike): void {
  for (let i = attached.length - 1; i >= 0; i--) {
    const entry = attached[i];
    if (!entry || (publication && entry.publication !== publication)) continue;
    entry.track.off(TrackEvent.Ended, entry.handler);
    attached.splice(i, 1);
  }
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

async function guardDevice(what: string, action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch (error) {
    const kind = failureKind(error);
    // The original error is kept in the log; the UI only gets the kind.
    log.error('media', `${what} failed`, { kind, ...errorData(error) });
    throw new MediaFailureError(kind);
  }
}

/**
 * Screen shares: "detail" hint. The default choice is 1080p at 15 fps and about 1.5 Mbps; a higher
 * choice (ADR-0031) is opt-in. Capture and encoding both come from videoQuality.ts.
 */
function shareCapture(choice: ScreenChoice) {
  return { contentHint: 'detail', resolution: screenCapture(choice) } as const;
}
/**
 * Computer sound is on by default. restrictOwnAudio keeps this app's own sound (the other people
 * in the call) out of the capture, so they do not hear themselves back.
 */
const SHARE_AUDIO = { restrictOwnAudio: true } as const;
/** Simulcast: the full layer plus one cheap lower layer for viewers who pick Low (dynacast skips unused ones). */
function sharePublish(choice: ScreenChoice) {
  const lower = screenLowerLayer(choice);
  return {
    screenShareEncoding: screenEncoding(choice),
    screenShareSimulcastLayers: [
      new VideoPreset(lower.width, lower.height, lower.maxBitrate, lower.maxFramerate),
    ],
    simulcast: true,
  };
}

const RESOLUTION_PRESETS = {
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

/** The protocol's TrackSource values (livekit-server-sdk uses the same enum). */
const CAMERA_SOURCE = 1;
const MICROPHONE_SOURCE = 2;

type Permissions = { canPublish: boolean; canPublishSources: readonly number[] } | undefined;

/** An empty canPublishSources list means every source is allowed. */
function sourceAllowed(permissions: Permissions, source: number): boolean {
  if (!permissions) return true;
  if (!permissions.canPublish) return false;
  const sources = permissions.canPublishSources;
  return sources.length === 0 || sources.includes(source);
}

/** The server lets you publish a camera (the host can turn cameras off). */
export const cameraAllowed = (permissions: Permissions): boolean =>
  sourceAllowed(permissions, CAMERA_SOURCE);

/** The server lets you publish a microphone (the host can turn microphones off). */
export const micAllowed = (permissions: Permissions): boolean =>
  sourceAllowed(permissions, MICROPHONE_SOURCE);

function toLocalMedia(participant: Participant): LocalMedia {
  const camera = participant.getTrackPublication(Track.Source.Camera);
  const microphone = participant.getTrackPublication(Track.Source.Microphone);
  return {
    // A track whose device ended (unplugged) counts as off even while still published.
    micEnabled:
      !!microphone?.track &&
      !microphone.isMuted &&
      microphone.track.mediaStreamTrack?.readyState !== 'ended',
    micAllowed: micAllowed(participant.permissions),
    cameraEnabled:
      !!camera?.track && !camera.isMuted && camera.track.mediaStreamTrack?.readyState !== 'ended',
    cameraAllowed: cameraAllowed(participant.permissions),
  };
}

function toView(participant: Participant, isLocal: boolean): ParticipantView {
  const camera = participant.getTrackPublication(Track.Source.Camera);
  const microphone = participant.getTrackPublication(Track.Source.Microphone);
  const share = participant.getTrackPublication(Track.Source.ScreenShare);
  const shareAudio = participant.getTrackPublication(Track.Source.ScreenShareAudio);
  return {
    shareAvailable: !!share,
    // 'lost' is the SDK's ConnectionQuality.Lost: the server stopped hearing from this person.
    connectionLost: !isLocal && (participant.connectionQuality as string) === 'lost',
    // Only for a watched remote share (the audio is subscribed together with the video).
    shareAudioTrack: !isLocal && shareAudio?.track ? (shareAudio.track as AttachableTrack) : null,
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
    // Kept apart from audioTrack/shareAudioTrack so nothing plays your own sound back.
    ownAudioTrack:
      isLocal && microphone?.track && !microphone.isMuted
        ? (microphone.track as AttachableTrack)
        : null,
    ownShareAudioTrack: isLocal && shareAudio?.track ? (shareAudio.track as AttachableTrack) : null,
  };
}

/** Writes the room's main events to the log (no media, no names, no tokens). */
function traceRoom(emitter: LooseEmitter, room: Room): void {
  const source = (p: { source?: string } | undefined) => p?.source ?? 'unknown';
  emitter.on(RoomEvent.Reconnecting, () => log.warn('room', 'reconnecting'));
  emitter.on(RoomEvent.Reconnected, () => log.info('room', 'reconnected'));
  emitter.on(RoomEvent.Disconnected, (reason?: unknown) =>
    log.warn('room', 'disconnected', { reason: String(reason ?? 'unknown') }),
  );
  emitter.on(RoomEvent.ConnectionStateChanged, (state: unknown) =>
    log.debug('room', 'connection state', { state: String(state) }),
  );
  emitter.on(RoomEvent.MediaDevicesError, (error: unknown) =>
    log.error('media', 'devices error', errorData(error)),
  );
  emitter.on(RoomEvent.ParticipantConnected, () =>
    log.info('room', 'participant joined', { participants: room.remoteParticipants.size + 1 }),
  );
  emitter.on(RoomEvent.ParticipantDisconnected, () =>
    log.info('room', 'participant left', { participants: room.remoteParticipants.size + 1 }),
  );
  emitter.on(RoomEvent.LocalTrackPublished, (p: { source?: string }) =>
    log.info('track', 'local published', { source: source(p) }),
  );
  emitter.on(RoomEvent.LocalTrackUnpublished, (p: { source?: string }) =>
    log.info('track', 'local unpublished', { source: source(p) }),
  );
  emitter.on(RoomEvent.TrackPublished, (p: { source?: string }) =>
    log.debug('track', 'remote published', { source: source(p) }),
  );
  emitter.on(RoomEvent.TrackSubscribed, (_t: unknown, p: { source?: string }) =>
    log.info('track', 'subscribed', { source: source(p) }),
  );
  emitter.on(RoomEvent.TrackUnsubscribed, (_t: unknown, p: { source?: string }) =>
    log.debug('track', 'unsubscribed', { source: source(p) }),
  );
  emitter.on(RoomEvent.TrackSubscriptionFailed, (_sid: unknown, _p: unknown, reason?: unknown) =>
    log.error('track', 'subscription failed', { reason: String(reason ?? 'unknown') }),
  );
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

  // Your own quality choices. The camera ones are written to the room defaults (used the next time
  // the camera starts); the screen one is read when a share starts.
  let cameraResolution: VideoResolution = '720p';
  let cameraQuality: CameraQuality = 'auto';
  let screenChoice: ScreenChoice = DEFAULT_SCREEN_CHOICE;
  const applyCameraDefaults = (): void => {
    const base = RESOLUTION_PRESETS[cameraResolution];
    const capture = cameraCapture(cameraQuality);
    room.options.videoCaptureDefaults = {
      ...room.options.videoCaptureDefaults,
      resolution: capture ?? base.resolution,
    };
    room.options.publishDefaults = {
      ...room.options.publishDefaults,
      videoEncoding: cameraEncoding(cameraQuality) ?? base.encoding,
    };
  };
  const restartCameraTrack = async (): Promise<void> => {
    await room.localParticipant.setCameraEnabled(false);
    await room.localParticipant.setCameraEnabled(true);
  };

  // autoSubscribe is off: audio and camera are subscribed here, a screen share only on request.
  const subscribeUnlessShare = (publication: SubscribablePublication): void => {
    if (isShareSource(publication.source)) return;
    publication.setSubscribed(true);
  };
  // People whose share the viewer is watching: their share sound is subscribed as soon as it
  // is published (it can appear a moment after the video).
  const watched = new Set<string>();
  const onTrackPublished = (
    publication: SubscribablePublication,
    participant?: { identity?: string },
  ) => {
    if (
      publication.source === Track.Source.ScreenShareAudio &&
      participant?.identity &&
      watched.has(participant.identity)
    ) {
      publication.setSubscribed(true);
      return;
    }
    subscribeUnlessShare(publication);
  };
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
      traceRoom(emitter, room);
      log.info('room', 'connecting', { server: new URL(url).host });
      try {
        await room.connect(url, token, { autoSubscribe: false });
        log.info('room', 'connected', { participants: room.remoteParticipants.size + 1 });
      } catch (error) {
        log.error('room', 'connect failed', errorData(error));
        stopAutoSubscribing();
        throw isRoomFull(error) ? new RoomFullError() : error;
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
      watched.clear();
      await room.disconnect(true);
    },
    setScreenShareEnabled: (enabled, withAudio = true) =>
      guardDevice(enabled ? 'screen share start' : 'screen share stop', async () => {
        if (!enabled) {
          await room.localParticipant.setScreenShareEnabled(false);
          log.info('share', 'stopped');
          return;
        }
        log.info('share', 'starting', { audioRequested: withAudio });
        try {
          await room.localParticipant.setScreenShareEnabled(
            true,
            { ...shareCapture(screenChoice), audio: withAudio ? SHARE_AUDIO : false },
            sharePublish(screenChoice),
          );
        } catch (error) {
          // Never leave half a share behind (for example the video published but not its sound):
          // viewers would see an empty grey tile.
          await room.localParticipant.setScreenShareEnabled(false).catch(() => undefined);
          throw error;
        }
        const video = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
        const settings = video?.track?.mediaStreamTrack?.getSettings?.();
        log.info('share', 'published', {
          videoPublished: !!video,
          audioPublished: !!room.localParticipant.getTrackPublication(
            Track.Source.ScreenShareAudio,
          ),
          width: settings?.width ?? 0,
          height: settings?.height ?? 0,
          fps: settings?.frameRate ?? 0,
          trackState: video?.track?.mediaStreamTrack?.readyState ?? 'none',
        });
      }),
    setShareSubscribed: (participantId, subscribed) => {
      log.debug('share', subscribed ? 'watch' : 'unwatch', {
        participant: participantId,
        videoPublished: !!room.remoteParticipants
          .get(participantId)
          ?.getTrackPublication(Track.Source.ScreenShare),
        audioPublished: !!room.remoteParticipants
          .get(participantId)
          ?.getTrackPublication(Track.Source.ScreenShareAudio),
      });
      if (subscribed) watched.add(participantId);
      else watched.delete(participantId);
      const participant = room.remoteParticipants.get(participantId);
      participant?.getTrackPublication(Track.Source.ScreenShare)?.setSubscribed(subscribed);
      participant?.getTrackPublication(Track.Source.ScreenShareAudio)?.setSubscribed(subscribed);
    },
    onShareEnded: (listener) => {
      const attached: Attached[] = [];
      const onPublished = (publication: PubLike) => {
        if (publication.source !== Track.Source.ScreenShare || !publication.track) return;
        publication.track.on(TrackEvent.Ended, listener);
        attached.push({ publication, track: publication.track, handler: listener });
      };
      const onUnpublished = (publication: PubLike) => detachFor(attached, publication);
      emitter.on(RoomEvent.LocalTrackPublished, onPublished);
      emitter.on(RoomEvent.LocalTrackUnpublished, onUnpublished);
      return () => {
        emitter.off(RoomEvent.LocalTrackPublished, onPublished);
        emitter.off(RoomEvent.LocalTrackUnpublished, onUnpublished);
        detachFor(attached);
      };
    },
    switchDevice: (kind: DeviceKind, deviceId: string) =>
      guardDevice(`switch ${kind}`, async () => {
        const ok = await room.switchActiveDevice(kind, deviceId, true);
        if (!ok) throw new MediaFailureError('unknown');
      }),
    setVideoResolution: (resolution: VideoResolution, restartCamera: boolean) =>
      guardDevice('set video resolution', async () => {
        // Used the next time the camera starts: capture size and the top publish encoding.
        // Simulcast stays on, the SDK derives the lower layers from the capture size.
        cameraResolution = resolution;
        applyCameraDefaults();
        if (restartCamera) await restartCameraTrack();
      }),
    setCameraQuality: (quality: CameraQuality, restart: boolean) =>
      guardDevice('set camera quality', async () => {
        cameraQuality = quality;
        applyCameraDefaults();
        if (restart) await restartCameraTrack();
      }),
    setScreenQuality: async (choice: ScreenChoice, sharing: boolean) => {
      screenChoice = choice;
      if (!sharing) return 'live';
      // Live: change the running capture and the top encoding. Browsers do not always allow it
      // (the picked window or screen decides), so any failure means "next share".
      try {
        const publication = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
        const track = publication?.track as LocalVideoTrack | undefined;
        if (!track?.mediaStreamTrack) return 'next';
        await track.mediaStreamTrack.applyConstraints(screenCapture(choice));
        const sender = track.sender;
        if (sender) {
          const { maxBitrate, maxFramerate } = screenEncoding(choice);
          const parameters = sender.getParameters();
          for (const encoding of parameters.encodings ?? []) {
            // Only the full-size layer follows the choice; the lower simulcast layer stays cheap.
            if (encoding.scaleResolutionDownBy && encoding.scaleResolutionDownBy > 1) continue;
            encoding.maxBitrate = maxBitrate;
            encoding.maxFramerate = maxFramerate;
          }
          await sender.setParameters(parameters);
        }
        log.info('share', 'quality changed live', { choice });
        return 'live';
      } catch (error) {
        log.warn('share', 'quality applies on the next share', errorData(error));
        return 'next';
      }
    },
    setViewerQuality: (participantId: string, source: TileSource, quality: ViewerQuality) => {
      const publication = room.remoteParticipants
        .get(participantId)
        ?.getTrackPublication(source === 'camera' ? Track.Source.Camera : Track.Source.ScreenShare);
      // Only a subscribed remote video can be steered; with adaptive stream the SDK still lowers
      // the layer to the tile size, so this is the highest layer wanted, not a fixed one.
      (publication as RemoteTrackPublication | undefined)?.setVideoQuality(toVideoQuality(quality));
    },
    setMicrophoneEnabled: (enabled) =>
      guardDevice(`microphone ${enabled ? 'on' : 'off'}`, () =>
        room.localParticipant.setMicrophoneEnabled(enabled),
      ),
    setCameraEnabled: (enabled) =>
      guardDevice(`camera ${enabled ? 'on' : 'off'}`, () =>
        room.localParticipant.setCameraEnabled(enabled),
      ),
    localMedia: () => toLocalMedia(room.localParticipant),
    snapshotParticipants: () => {
      const speakers = room.activeSpeakers.map((speaker) => speaker.identity);
      return [
        toView(room.localParticipant, true),
        ...[...room.remoteParticipants.values()].map((participant) => {
          const rank = speakers.indexOf(participant.identity);
          const view = toView(participant, false);
          return rank >= 0 ? { ...view, speakingRank: rank } : view;
        }),
      ];
    },
    onChange: (listener) => listen(CHANGE_EVENTS, listener),
    onStatus: (listener) => {
      const reconnecting = () => listener('reconnecting');
      const reconnected = () => listener('reconnected');
      const disconnected = (reason?: unknown) => listener(disconnectEvent(reason));
      emitter.on(RoomEvent.Reconnecting, reconnecting);
      // The signal connection dropped first: the person is effectively cut off, so say so early.
      emitter.on(RoomEvent.SignalReconnecting, reconnecting);
      emitter.on(RoomEvent.Reconnected, reconnected);
      emitter.on(RoomEvent.Disconnected, disconnected);
      return () => {
        emitter.off(RoomEvent.Reconnecting, reconnecting);
        emitter.off(RoomEvent.SignalReconnecting, reconnecting);
        emitter.off(RoomEvent.Reconnected, reconnected);
        emitter.off(RoomEvent.Disconnected, disconnected);
      };
    },
    sendData: (topic, bytes) =>
      room.localParticipant.publishData(bytes as Uint8Array<ArrayBuffer>, {
        reliable: true,
        topic,
      }),
    onData: (listener) => {
      const handler = (
        payload: Uint8Array,
        participant?: { identity?: string; name?: string },
        _kind?: unknown,
        topic?: string,
      ) => {
        // No known sender: dropped, so a packet can never be shown under a made-up name.
        if (!participant?.identity) return;
        listener(topic, payload, { id: participant.identity, name: participant.name || 'Guest' });
      };
      emitter.on(RoomEvent.DataReceived, handler);
      return () => emitter.off(RoomEvent.DataReceived, handler);
    },
    onPresence: (listener) => {
      const make =
        (kind: 'joined' | 'left') =>
        (participant: { identity: string; name?: string; joinedAt?: Date }) =>
          listener({
            kind,
            id: participant.identity,
            name: participant.name || 'Guest',
            joinedAt: participant.joinedAt?.getTime() ?? null,
          });
      const joined = make('joined');
      const left = make('left');
      emitter.on(RoomEvent.ParticipantConnected, joined);
      emitter.on(RoomEvent.ParticipantDisconnected, left);
      return () => {
        emitter.off(RoomEvent.ParticipantConnected, joined);
        emitter.off(RoomEvent.ParticipantDisconnected, left);
      };
    },
    joiners: () =>
      [room.localParticipant, ...room.remoteParticipants.values()].flatMap((p) => {
        const joinedAt = p.joinedAt?.getTime();
        return typeof joinedAt === 'number' ? [{ name: p.name || 'Guest', joinedAt }] : [];
      }),
    metadata: () => room.metadata ?? '',
    onMetadata: (listener) => {
      const handler = (metadata: string) => listener(metadata);
      emitter.on(RoomEvent.RoomMetadataChanged, handler);
      return () => emitter.off(RoomEvent.RoomMetadataChanged, handler);
    },
    joinTimes: () =>
      [room.localParticipant, ...room.remoteParticipants.values()]
        .map((p) => p.joinedAt?.getTime())
        .filter((t): t is number => typeof t === 'number'),
    // A microphone or camera track that ends by itself (unplugged, or taken by another app).
    onDeviceEnded: (listener) => {
      const attached: Attached[] = [];
      const onPublished = (publication: PubLike) => {
        const device: MediaDevice | null =
          publication.source === Track.Source.Microphone
            ? 'microphone'
            : publication.source === Track.Source.Camera
              ? 'camera'
              : null;
        if (!device || !publication.track) return;
        const handler = () => listener(device);
        publication.track.on(TrackEvent.Ended, handler);
        attached.push({ publication, track: publication.track, handler });
      };
      const onUnpublished = (publication: PubLike) => detachFor(attached, publication);
      emitter.on(RoomEvent.LocalTrackPublished, onPublished);
      emitter.on(RoomEvent.LocalTrackUnpublished, onUnpublished);
      return () => {
        emitter.off(RoomEvent.LocalTrackPublished, onPublished);
        emitter.off(RoomEvent.LocalTrackUnpublished, onUnpublished);
        detachFor(attached);
      };
    },
  };
}
