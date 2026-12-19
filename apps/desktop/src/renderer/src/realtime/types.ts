import type { CameraQuality, SubtitleCard, ViewerQuality } from '@hostbridge/shared';
import type { ScreenChoice, TileSource } from './videoQuality';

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
  /** The owner locked the room: only the owner can join until it is unlocked. */
  | 'room_locked'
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

/** The media server refused the join because the room is full. */
export class RoomFullError extends Error {
  constructor() {
    super('Room is full');
    this.name = 'RoomFullError';
  }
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
  /** The browser track behind it (real LiveKit tracks have it); used only for the stats chip. */
  mediaStreamTrack?: MediaStreamTrack;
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
  /** The computer sound that goes with a watched remote share. Never your own. */
  shareAudioTrack: AttachableTrack | null;
  /** Your own microphone, for subtitles only (never played back or shown). Local participant only. */
  ownAudioTrack?: AttachableTrack | null;
  /** Your own shared computer sound, for subtitles only. Local participant only. */
  ownShareAudioTrack?: AttachableTrack | null;
  /** Someone else whose connection dropped (the server sees them as lost): shown blurred. */
  connectionLost?: boolean;
  /** Position in LiveKit's active speakers list (0 = loudest); absent when not speaking. */
  speakingRank?: number;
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
  /** False while the host has turned microphones off for you (you cannot start the microphone). */
  micAllowed: boolean;
  cameraEnabled: boolean;
  /** False while the host has turned cameras off for you (you cannot start the camera). */
  cameraAllowed: boolean;
  /** You are sharing your screen. */
  sharing: boolean;
  /** Ids of the participants whose share you are watching (at most MAX_WATCHED_SHARES). */
  watching: string[];
  participants: ParticipantView[];
  /** Kept across calls: the choices are applied when the next call starts. */
  selectedDevices: SelectedDevices;
  videoResolution: VideoResolution;
  error: CallError | null;
  /** Counts every error that is set, so the same error twice in a row is still a new event. */
  errorSeq?: number;
}

export type RoomStatusEvent =
  | 'reconnecting'
  | 'reconnected'
  | 'disconnected'
  /** The owner removed this person (LiveKit participant_removed). */
  | 'removed'
  /** The room was closed (owner ended it). */
  | 'ended';

/** One line in the chat panel. Kept in memory only (ADR-0015). */
export type ChatItem =
  | {
      id: string;
      kind: 'message';
      senderId: string;
      senderName: string;
      isLocal: boolean;
      text: string;
      /** Epoch milliseconds when it was received. Show with formatClockIST. */
      at: number;
      /** Your own message that could not be sent. */
      failed?: boolean;
      /** Matches the stored copy of the message (ADR-0028); absent for v1 packets. */
      clientId?: string;
    }
  | {
      id: string;
      kind: 'joined' | 'left';
      name: string;
      /** Epoch milliseconds of the join or leave. Show with formatClockIST. */
      at: number;
    }
  /** A block of subtitle lines sent into the chat (ADR-0030), live or from the stored copy. */
  | {
      id: string;
      kind: 'subtitle-card';
      senderId: string;
      senderName: string;
      isLocal: boolean;
      card: SubtitleCard;
      at: number;
      /** Matches the stored copy (the packet's cid). */
      clientId: string;
    }
  /** The owner closed or reopened the chat (shown to everyone). */
  | { id: string; kind: 'chat-closed' | 'chat-opened'; at: number }
  /** "Meeting started by <name> at <time>". Always the first item, at most one. */
  | { id: string; kind: 'started'; name: string; at: number }
  /** Someone who was already in the call when you joined ("X is in the call", no time). */
  | { id: string; kind: 'present'; name: string }
  /** Someone turned their subtitles on or off ("<name> turned subtitles on"). */
  | {
      id: string;
      kind: 'subtitles';
      name: string;
      on: boolean;
      answers?: boolean;
      /** The owner saves the subtitles on their PC. */
      history?: boolean;
      at: number;
    };

export interface ChatSnapshot {
  items: readonly ChatItem[];
  /** Messages from others that arrived while the chat was closed. */
  unread: number;
  /** The owner closed the chat: only the owner can send. From the room metadata, live. */
  chatClosed: boolean;
  /** Identity of the room owner (from the room metadata, written only by the API); null until known. */
  ownerIdentity: string | null;
  /** Epoch ms the meeting started (room metadata, else the earliest join seen); null before connecting. */
  meetingStartedAt: number | null;
  /** Ids of the other people whose subtitles are on. The array is replaced only when it changes. */
  subtitlesOn: readonly string[];
  /** Whether your messages are saved (signed in): false shows the guest note. Absent when unknown. */
  saving?: boolean;
  /** A short problem line about saving a message, or absent. */
  note?: string;
}

/** A stored message of the room chat, as the chat panel merges it with the live ones. */
export interface StoredChatMessage {
  clientId: string;
  senderId: string;
  senderName: string;
  isLocal: boolean;
  text: string;
  /** Set for a stored subtitle message (then `text` is its preview). */
  card?: SubtitleCard;
  /** Epoch milliseconds. */
  at: number;
}

/** Reached as `session.chat`. Read it with useSyncExternalStore(subscribe, getSnapshot). */
export interface CallChat {
  subscribe(listener: () => void): () => void;
  /** The same object is returned until something changes. */
  getSnapshot(): ChatSnapshot;
  /** Resolves when done; a failed send adds your message with `failed: true` (never rejects). */
  send(text: string): Promise<void>;
  /** Tell the store whether the chat panel is open: opening clears `unread`. */
  setOpen(open: boolean): void;
  /**
   * Tells the others that your subtitles are on or off, whether AI answers are on too, and whether you (the owner) save
   * them as room history (a tiny
   * data message; never throws).
   */
  setSubtitlesOn(on: boolean, answers?: boolean, history?: boolean): void;
  /** Adds stored messages that have no live copy yet (deduped by client id). */
  addStored?(messages: readonly StoredChatMessage[]): void;
  /**
   * Publishes a subtitle card to everyone connected (data topic, ADR-0030) and shows it in your own
   * panel. Resolves true when published; false when not connected, closed for you, or too large.
   */
  sendSubtitleCard?(card: SubtitleCard, clientId: string): Promise<boolean>;
  /** True while connected to the room (live publishing possible). */
  isLive?(): boolean;
}

/** Your own microphone and camera as the room has them now (not what a button last asked for). */
export interface LocalMedia {
  /** A microphone track is published and not muted. */
  micEnabled: boolean;
  /** The server lets you publish a microphone (the host can turn microphones off). */
  micAllowed: boolean;
  /** A camera track is published and not muted. */
  cameraEnabled: boolean;
  /** The server lets you publish a camera (the host can turn cameras off). */
  cameraAllowed: boolean;
}

export interface PresenceEvent {
  kind: 'joined' | 'left';
  id: string;
  name: string;
  /** Epoch ms from the server; null when unknown. */
  joinedAt: number | null;
}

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
  /**
   * Starts or stops your screen share. `withAudio` adds the computer's sound (default true).
   * Throws MediaFailureError on failure.
   */
  setScreenShareEnabled(enabled: boolean, withAudio?: boolean): Promise<void>;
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
  /**
   * Your camera quality (ADR-0031). `auto` keeps the resolution chosen above. With restartCamera
   * the camera track is stopped and started again so it takes effect now. Throws MediaFailureError.
   */
  setCameraQuality?(quality: CameraQuality, restartCamera: boolean): Promise<void>;
  /**
   * Your screen share quality, used by the next share. While `sharing`, it is applied to the
   * running share when the browser allows it ('live'); otherwise it waits for the next one ('next').
   */
  setScreenQuality?(choice: ScreenChoice, sharing: boolean): Promise<'live' | 'next'>;
  /** The highest layer you accept for one remote camera or screen share (never your own). */
  setViewerQuality?(participantId: string, source: TileSource, quality: ViewerQuality): void;
  snapshotParticipants(): ParticipantView[];
  /** Your own mic and camera state, read from the room (follows server mutes and permissions). */
  localMedia(): LocalMedia;
  /** Called when participants or their tracks change. Returns an unsubscribe function. */
  onChange(listener: () => void): () => void;
  onStatus(listener: (event: RoomStatusEvent) => void): () => void;
  /** Called when a local device track ends by itself (unplugged, or taken by another app). */
  onDeviceEnded(listener: (device: MediaDevice) => void): () => void;
  /** Sends bytes to everyone on a data topic (reliable). Rejects when it could not be sent. */
  sendData(topic: string, bytes: Uint8Array): Promise<void>;
  /** Data from others. Packets with no known sender are never delivered. */
  onData(
    listener: (
      topic: string | undefined,
      bytes: Uint8Array,
      sender: { id: string; name: string },
    ) => void,
  ): () => void;
  /** Someone else joined or left. */
  onPresence(listener: (event: PresenceEvent) => void): () => void;
  /** Epoch ms join times of the people present, you included (those that are known). */
  joinTimes(): number[];
  /** The same people with their names, for the fallback "started by" line. */
  joiners(): Array<{ name: string; joinedAt: number }>;
  /** The room metadata text as the server has it now ('' when none). */
  metadata(): string;
  /** The room metadata changed (it can arrive after you connected). */
  onMetadata(listener: (metadata: string) => void): () => void;
}
