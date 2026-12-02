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
  | 'connection_lost';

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
}

export interface CallState {
  status: ConnectionStatus;
  micEnabled: boolean;
  cameraEnabled: boolean;
  participants: ParticipantView[];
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
  snapshotParticipants(): ParticipantView[];
  /** Called when participants or their tracks change. Returns an unsubscribe function. */
  onChange(listener: () => void): () => void;
  onStatus(listener: (event: RoomStatusEvent) => void): () => void;
  /** Called when a local device track ends by itself (unplugged, or taken by another app). */
  onDeviceEnded(listener: (device: MediaDevice) => void): () => void;
}
