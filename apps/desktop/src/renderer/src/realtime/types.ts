export type ConnectionStatus =
  'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'failed';

export type MediaDevice = 'microphone' | 'camera';

/** Why a media device could not be used (mapped from the browser's getUserMedia errors). */
export type MediaFailureKind = 'permission_denied' | 'no_device' | 'device_in_use' | 'unknown';

export type CallErrorKind =
  | MediaFailureKind
  /** A device that was working stopped (unplugged, or another app took it). */
  | 'device_lost'
  | 'token_rejected'
  /** The room owner removed this person. */
  | 'removed'
  | 'room_full'
  | 'rate_limited'
  /** The owner ended the room while this person was in it. */
  | 'room_ended'
  /** The sign-in ended; the person must sign in again to continue. */
  | 'signed_out'
  | 'token_unreachable'
  | 'connect_failed'
  | 'connection_lost'
  /** Three people already share; a fourth share is refused on this side. */
  | 'too_many_sharers'
  /** Two shares are already being watched; a third watch request is refused. */
  | 'watch_limit'
  /** Starting the share failed for a reason other than the person cancelling. */
  | 'share_failed'
  /** The share stopped by itself (the OS or the shared window ended it). */
  | 'share_ended'
  /** Switching to the chosen microphone, speaker or camera failed. */
  | 'device_failed';

export interface CallError {
  kind: CallErrorKind;
  /** Set for device errors, so the message can name the microphone or the camera. */
  device?: MediaDevice;
}

export class MediaFailureError extends Error {
  readonly kind: MediaFailureKind;
  constructor(kind: MediaFailureKind) {
    super(`Media device failure: ${kind}`);
    this.name = 'MediaFailureError';
    this.kind = kind;
  }
}

/** A media track that can be shown in an element. Real LiveKit tracks fit this. */
export interface AttachableTrack {
  attach(element: HTMLMediaElement): unknown;
  detach(element: HTMLMediaElement): unknown;
}

export interface ParticipantView {
  id: string;
  name: string;
  isLocal: boolean;
  videoTrack: AttachableTrack | null;
  /** Remote participants only. Local audio is never played back (no echo). */
  audioTrack: AttachableTrack | null;
  /** This person has a screen share running (also true for you while you share). */
  shareAvailable: boolean;
  /** The share video, only for a remote share that is being watched (subscribed). Never your own. */
  shareTrack: AttachableTrack | null;
}

/** Most shares one person can watch at once, and most people who can share at once. */
export const MAX_WATCHED_SHARES = 2;
export const MAX_SHARERS = 3;

export type DeviceKind = 'audioinput' | 'audiooutput' | 'videoinput';
export type VideoResolution = '360p' | '720p' | '1080p';
export const DEFAULT_VIDEO_RESOLUTION: VideoResolution = '720p';

export interface DeviceOption {
  id: string;
  label: string;
}

export interface DeviceLists {
  audioInputs: DeviceOption[];
  audioOutputs: DeviceOption[];
  videoInputs: DeviceOption[];
}

/** The chosen device per kind. null means the system default. */
export interface SelectedDevices {
  audioInput: string | null;
  audioOutput: string | null;
  videoInput: string | null;
}

export interface CallState {
  status: ConnectionStatus;
  micEnabled: boolean;
  cameraEnabled: boolean;
  /** You are sharing your screen. */
  sharing: boolean;
  /** Ids of the participants whose share you are watching (at most MAX_WATCHED_SHARES). */
  watching: string[];
  participants: ParticipantView[];
  /** Kept across calls: the choices are applied when the next call starts. */
  selectedDevices: SelectedDevices;
  videoResolution: VideoResolution;
  error: CallError | null;
}

export type RoomStatusEvent =
  | 'reconnecting'
  | 'reconnected'
  | 'disconnected'
  /** The owner removed this person (LiveKit participant_removed). */
  | 'removed'
  /** The room was closed (owner ended it). */
  | 'ended';

/**
 * The small part of a LiveKit room that the call session needs. A thin adapter implements it
 * with the real SDK; tests implement it with a fake.
 */
export interface RoomLike {
  connect(url: string, token: string): Promise<void>;
  /** Leaves the room and stops every local track. Safe to call more than once. */
  disconnect(): Promise<void>;
  /** Throws MediaFailureError when the device cannot be used. */
  setMicrophoneEnabled(enabled: boolean): Promise<void>;
  setCameraEnabled(enabled: boolean): Promise<void>;
  /** Starts or stops your screen share (no audio). Throws MediaFailureError on failure. */
  setScreenShareEnabled(enabled: boolean): Promise<void>;
  /** Subscribes to or drops one remote participant's screen share. */
  setShareSubscribed(participantId: string, subscribed: boolean): void;
  /** Called when your own share track ends by itself (the OS or the shared window ended it). */
  onShareEnded(listener: () => void): () => void;
  /** Switches the active device of one kind (before or during the call). Throws MediaFailureError. */
  switchDevice(kind: DeviceKind, deviceId: string): Promise<void>;
  /**
   * Sets the camera capture and publish quality. With restartCamera the camera track is
   * stopped and started again so the new quality takes effect now. Throws MediaFailureError.
   */
  setVideoResolution(resolution: VideoResolution, restartCamera: boolean): Promise<void>;
  snapshotParticipants(): ParticipantView[];
  /** Called when participants or their tracks change. Returns an unsubscribe function. */
  onChange(listener: () => void): () => void;
  onStatus(listener: (event: RoomStatusEvent) => void): () => void;
  /** Called when a local device track ends by itself (unplugged, or taken by another app). */
  onDeviceEnded(listener: (device: MediaDevice) => void): () => void;
}
