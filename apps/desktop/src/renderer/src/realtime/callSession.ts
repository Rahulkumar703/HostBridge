import type { TokenResponse } from '@hostbridge/shared';
import {
  MAX_SHARERS,
  MAX_WATCHED_SHARES,
  MediaFailureError,
  RoomFullError,
  type CallError,
  type CallErrorKind,
  type CallState,
  type DeviceKind,
  type DeviceLists,
  type DeviceOption,
  type CallChat,
  type MediaDevice,
  type RoomLike,
  type ParticipantView,
} from './types';
import { ChatStore } from './chatStore';
import { CallQualityStore, type CallQuality } from './callQuality';
import { errorData, log } from '../log';
import { TokenError } from './tokenClient';
import { ApiError } from '../api/apiClient';

/** Waits before each new attempt to save a chat message that failed for a network reason. */
export const STORE_RETRY_DELAYS_MS = [500, 1500] as const;

/** Waits before each new attempt after the connection was lost (3 tries). */
export const REJOIN_DELAYS_MS = [400, 800, 1600] as const;

export interface CallSessionDeps {
  /** Test hook: replaces REJOIN_DELAYS_MS. */
  rejoinDelaysMs?: readonly number[];
  createRoom(): RoomLike;
  fetchToken(args: {
    apiUrl: string;
    code: string;
    displayName: string;
    accessToken?: string;
    signal: AbortSignal;
  }): Promise<TokenResponse>;
  /** Lists the media devices (navigator.mediaDevices.enumerateDevices). Fakeable in tests. */
  enumerateDevices?(): Promise<Array<{ deviceId: string; kind: string; label: string }>>;
  /** Saves an in-call message for a signed-in person (POST /m/rooms/:code/messages, ADR-0028). */
  storeRoomMessage?(args: {
    accessToken: string;
    code: string;
    text: string;
    clientId: string;
  }): Promise<unknown>;
  /** Test hook: replaces STORE_RETRY_DELAYS_MS. */
  storeRetryDelaysMs?: readonly number[];
}

export interface JoinParams {
  apiUrl: string;
  /** The call server the app is configured for. A token that points elsewhere is refused. */
  livekitUrl: string;
  code: string;
  displayName: string;
  /** Set when signed in: the person joins as their account. */
  accessToken?: string;
  /** A fresh access token for saving chat messages later in a long call (signed in only). */
  getAccessToken?(): Promise<string | null>;
  /** False for a voice call from a conversation: the camera stays off. Default true. */
  startCamera?: boolean;
}

/** What the screens use. The real implementation is CallSession; tests use fakes. */
export interface CallSessionApi {
  subscribe(listener: () => void): () => void;
  getState(): CallState;
  join(params: JoinParams): Promise<void>;
  leave(): Promise<void>;
  toggleMicrophone(): Promise<void>;
  toggleCamera(): Promise<void>;
  /** Starts sharing your screen. Refused with error 'too_many_sharers' when three already share. */
  startShare(withAudio?: boolean): Promise<void>;
  stopShare(): Promise<void>;
  /** Starts watching a remote share. A third at once is refused with error 'watch_limit'. */
  watchShare(participantId: string): void;
  unwatchShare(participantId: string): void;
  /** Lists microphones, speakers and cameras. Labels fall back to "Microphone 1" etc. */
  listDevices(): Promise<DeviceLists>;
  /** Picks a device. During a call it switches live; before a call it is applied on join. */
  setDevice(kind: DeviceKind, deviceId: string): Promise<void>;
  /** In-call chat: items, unread count, send. Cleared on join and leave. */
  readonly chat: CallChat;
  /** Video quality choices (ADR-0031). Absent in simple fakes: the Quality button is then hidden. */
  readonly quality?: CallQuality;
}

const INITIAL: CallState = {
  status: 'idle',
  micEnabled: false,
  micAllowed: true,
  cameraEnabled: false,
  cameraAllowed: true,
  sharing: false,
  watching: [],
  participants: [],
  selectedDevices: { audioInput: null, audioOutput: null, videoInput: null },
  error: null,
};

const SELECTED_KEY = {
  audioinput: 'audioInput',
  audiooutput: 'audioOutput',
  videoinput: 'videoInput',
} as const;

function options(
  devices: Array<{ deviceId: string; kind: string; label: string }>,
  kind: DeviceKind,
  fallback: string,
): DeviceOption[] {
  return devices
    .filter((d) => d.kind === kind && d.deviceId !== 'communications')
    .map((d, i) => ({ id: d.deviceId, label: d.label || `${fallback} ${i + 1}` }));
}

/** Maps a failed token request to what the person should be told. */
function tokenFailure(error: unknown): CallErrorKind {
  if (!(error instanceof TokenError) || error.kind !== 'rejected') return 'token_unreachable';
  switch (error.status) {
    case 401:
      return 'signed_out';
    case 403:
      // A locked room is not a removal, and trying again does not help until it is unlocked.
      return error.code === 'room_locked' ? 'room_locked' : 'removed';
    case 409:
      return 'room_full';
    case 429:
      return 'rate_limited';
    default:
      return 'token_rejected';
  }
}

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

/** True when every field of `next` already has that value in `current`. */
function sameFields<T extends object>(current: T, next: Partial<T>): boolean {
  return (Object.keys(next) as Array<keyof T>).every((key) => Object.is(current[key], next[key]));
}

/** The new people, but the objects (and the list) of before where nothing changed. */
function keepSame(before: ParticipantView[], after: ParticipantView[]): ParticipantView[] {
  const known = new Map(before.map((p) => [p.id, p]));
  const kept = after.map((p) => {
    const old = known.get(p.id);
    return old && sameFields(old, p) && sameFields(p, old) ? old : p;
  });
  return kept.length === before.length && kept.every((p, i) => p === before[i]) ? before : kept;
}

/**
 * One call. Owns the room, keeps a snapshot of the state for the UI, and guarantees that
 * leaving (or failing) stops every local track and removes every listener.
 */
export class CallSession implements CallSessionApi {
  private state: CallState = INITIAL;
  private readonly listeners = new Set<() => void>();
  private room: RoomLike | null = null;
  private abort: AbortController | null = null;
  private unsubscribers: Array<() => void> = [];
  /** Devices this session is switching off itself, so their "ended" event is not an error. */
  private readonly switchingOff = new Set<MediaDevice>();
  /** Incremented by join and leave, so a slow step from an old attempt is ignored. */
  private generation = 0;
  /** True while this session itself stops the share, so its "ended" event is not an error. */
  private stoppingShare = false;
  /** The first share is watched without asking, once per run of shares. */
  private autoWatched = false;
  /** The last join request, kept to ask for a fresh token when the connection is lost. */
  private params: JoinParams | null = null;

  private readonly chatStore = new ChatStore();
  /** In-call chat (ADR-0015): read it with useSyncExternalStore. Kept out of CallState. */
  readonly chat: CallChat = this.chatStore;
  /** Video quality choices (ADR-0031): read it with useSyncExternalStore. Kept out of CallState. */
  private readonly qualityStore = new CallQualityStore({
    room: () => this.room,
    connected: () => this.state.status === 'connected',
    cameraOn: () => this.state.cameraEnabled,
    sharing: () => this.state.sharing,
    runCameraRestart: (run) => this.runCameraRestart(run),
  });
  readonly quality: CallQuality = this.qualityStore;
  /** True while reconnecting after a lost connection, so the chat is kept. */
  private rejoining = false;

  constructor(private readonly deps: CallSessionDeps) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): CallState => this.state;

  /** The code of the room you are connected to right now, or null (live subtitle cards need it). */
  connectedCode = (): string | null =>
    this.state.status === 'connected' ? (this.params?.code ?? null) : null;

  async join(params: JoinParams): Promise<void> {
    const { status } = this.state;
    if (status !== 'idle' && status !== 'failed' && status !== 'disconnected') {
      return; // already in a call or joining
    }
    const generation = ++this.generation;
    log.info('call', 'joining');
    this.params = params;
    this.rejoining = false;
    this.chatStore.reset();
    this.qualityStore.reset();
    // Signed-in people save their messages; guests chat live only (ADR-0028).
    if (!params.accessToken) this.chatStore.setStorage(null);
    else if (this.deps.storeRoomMessage) {
      this.chatStore.setStorage((text, clientId) => this.storeMessage(params, text, clientId));
    }
    this.set(this.fresh({ status: 'connecting' }));
    const result = await this.establish(params, generation);
    if (result === 'aborted') return;
    if (result !== 'ok') {
      this.fail(result.kind);
      return;
    }
    await this.startMedia(generation, true, params.startCamera !== false);
  }

  /**
   * Saves one sent message, trying again with the same client id when the network fails. The live
   * copy is already shown, so a failure only adds a short note below the chat.
   */
  private async storeMessage(params: JoinParams, text: string, clientId: string): Promise<void> {
    const store = this.deps.storeRoomMessage;
    if (!store) return;
    const delays = this.deps.storeRetryDelaysMs ?? STORE_RETRY_DELAYS_MS;
    for (let attempt = 0; ; attempt++) {
      if (this.params !== params) return; // left meanwhile
      try {
        const accessToken = (await params.getAccessToken?.()) ?? params.accessToken;
        if (!accessToken) return;
        await store({ accessToken, code: params.code, text, clientId });
        this.chatStore.setNote(null);
        return;
      } catch (error) {
        const status = error instanceof ApiError ? error.status : 0;
        if (status === 403) {
          this.chatStore.setNote('Not saved: the chat is closed for you. Others saw it live.');
          return;
        }
        if (status === 429) {
          this.chatStore.setNote('You are sending too fast. That message was not saved.');
          return;
        }
        const delay = status >= 400 && status < 500 ? undefined : delays[attempt];
        if (delay === undefined) {
          this.chatStore.setNote('Could not save your last message. Others saw it live.');
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  /** Audio first: the microphone is enabled before the camera. A device that cannot be used
   * leaves the call running (you can still hear and see others) and shows a clear message. */
  private async startMedia(generation: number, mic: boolean, camera: boolean): Promise<void> {
    if (mic) await this.setMedia('microphone', true);
    if (camera && generation === this.generation) await this.setMedia('camera', true);
  }

  /**
   * Gets a token and connects a new room. Returns 'aborted' when the call was left meanwhile,
   * or the error to show. On success the state is "connected" and choices are applied.
   */
  private async establish(
    params: JoinParams,
    generation: number,
  ): Promise<'ok' | 'aborted' | { kind: CallErrorKind; retry: boolean }> {
    const abort = new AbortController();
    this.abort = abort;

    // An access token lives 15 minutes, a call longer: a rejoin needs the present one.
    let accessToken = params.accessToken;
    if (params.getAccessToken) {
      accessToken = (await params.getAccessToken().catch(() => null)) ?? accessToken;
      if (generation !== this.generation) return 'aborted';
    }

    let token: TokenResponse;
    try {
      token = await this.deps.fetchToken({
        apiUrl: params.apiUrl,
        code: params.code,
        displayName: params.displayName,
        ...(accessToken ? { accessToken } : {}),
        signal: abort.signal,
      });
    } catch (error) {
      if (generation !== this.generation) return 'aborted';
      log.error('call', 'token request failed', errorData(error));
      const kind = tokenFailure(error);
      return { kind, retry: kind === 'token_unreachable' };
    }
    if (generation !== this.generation) return 'aborted';

    // Only connect to the call server this app is configured for, whatever the API says.
    if (!sameOrigin(token.url, params.livekitUrl)) {
      log.error('call', 'token points to a different call server than the app is set up for');
      return { kind: 'connect_failed', retry: false };
    }

    const room = this.deps.createRoom();
    this.room = room;
    this.unsubscribers.push(
      room.onChange(() => {
        if (this.room === room) this.refresh(room);
      }),
      room.onStatus((event) => {
        if (this.room !== room) return;
        if (event === 'reconnecting') this.set({ status: 'reconnecting' });
        else if (event === 'reconnected') this.set({ status: 'connected', error: null });
        else if (event === 'removed') void this.connectionLost(room, 'removed');
        else if (event === 'ended') void this.connectionLost(room, 'room_ended');
        else void this.connectionLost(room, 'connection_lost');
      }),
      room.onDeviceEnded((device) => this.deviceEnded(room, device)),
      room.onShareEnded(() => this.shareEnded(room)),
    );

    try {
      await room.connect(token.url, token.token);
    } catch (error) {
      if (generation !== this.generation) {
        await room.disconnect().catch(() => undefined);
        return 'aborted';
      }
      log.error('call', 'connect failed', errorData(error));
      return error instanceof RoomFullError
        ? { kind: 'room_full', retry: false }
        : { kind: 'connect_failed', retry: true };
    }
    if (generation !== this.generation) {
      await room.disconnect().catch(() => undefined);
      return 'aborted';
    }

    this.set({ status: 'connected', error: null });
    this.chatStore.attach(room, !this.rejoining);
    this.refresh(room);
    await this.applyChoices(room, generation);
    return generation === this.generation ? 'ok' : 'aborted';
  }

  async leave(): Promise<void> {
    log.info('call', 'leaving');
    this.generation++;
    this.abort?.abort();
    this.abort = null;
    this.params = null;
    this.rejoining = false;
    await this.teardown();
    this.chatStore.reset();
    this.set(this.fresh());
  }

  async toggleMicrophone(): Promise<void> {
    await this.setMedia('microphone', !this.state.micEnabled);
  }

  async toggleCamera(): Promise<void> {
    await this.setMedia('camera', !this.state.cameraEnabled);
  }

  async listDevices(): Promise<DeviceLists> {
    const list = this.deps.enumerateDevices
      ? await this.deps.enumerateDevices()
      : await navigator.mediaDevices.enumerateDevices();
    return {
      audioInputs: options(list, 'audioinput', 'Microphone'),
      audioOutputs: options(list, 'audiooutput', 'Speaker'),
      videoInputs: options(list, 'videoinput', 'Camera'),
    };
  }

  async setDevice(kind: DeviceKind, deviceId: string): Promise<void> {
    const room = this.room;
    const key = SELECTED_KEY[kind];
    if (!room || this.state.status !== 'connected') {
      this.set({ selectedDevices: { ...this.state.selectedDevices, [key]: deviceId } });
      return;
    }
    // A switch can end the old track; that is not a lost device.
    const device = kind === 'audioinput' ? 'microphone' : kind === 'videoinput' ? 'camera' : null;
    if (device) this.switchingOff.add(device);
    try {
      await room.switchDevice(kind, deviceId);
      if (this.room !== room) return;
      this.set({
        selectedDevices: { ...this.state.selectedDevices, [key]: deviceId },
        error: this.state.error?.kind === 'device_failed' ? null : this.state.error,
      });
    } catch {
      if (this.room === room) this.set({ error: { kind: 'device_failed' } });
    } finally {
      if (device) this.switchingOff.delete(device);
    }
  }

  /** Applies the choices made before the call. A failed one is reported; the call goes on. */
  private async applyChoices(room: RoomLike, generation: number): Promise<void> {
    const { selectedDevices } = this.state;
    const wanted: Array<[DeviceKind, string | null]> = [
      ['audioinput', selectedDevices.audioInput],
      ['audiooutput', selectedDevices.audioOutput],
      ['videoinput', selectedDevices.videoInput],
    ];
    for (const [kind, id] of wanted) {
      if (!id || generation !== this.generation) continue;
      await room.switchDevice(kind, id).catch(() => {
        if (this.room === room) this.set({ error: { kind: 'device_failed' } });
      });
    }
    if (generation !== this.generation) return;
    await this.qualityStore.applyTo(room);
  }

  /** Restarts the camera for a quality change; it is not a lost device, and a failure is shown. */
  private async runCameraRestart(run: () => Promise<void>): Promise<boolean> {
    const room = this.room;
    if (!room) return false;
    this.switchingOff.add('camera');
    try {
      await run();
      if (this.room !== room) return false;
      this.refresh(room);
      return true;
    } catch (error) {
      if (this.room === room) {
        const kind = error instanceof MediaFailureError ? error.kind : 'unknown';
        // The restart may have left the camera off.
        this.set({ cameraEnabled: false, error: { kind, device: 'camera' } });
      }
      return false;
    } finally {
      this.switchingOff.delete('camera');
    }
  }

  private fresh(partial: Partial<CallState> = {}): CallState {
    const { selectedDevices } = this.state;
    return { ...INITIAL, selectedDevices, ...partial };
  }

  /** `withAudio` shares the computer's sound too; on by default, the person can turn it off. */
  async startShare(withAudio = true): Promise<void> {
    const room = this.room;
    if (!room || this.state.sharing || this.state.status !== 'connected') return;
    if (this.state.participants.filter((p) => p.shareAvailable).length >= MAX_SHARERS) {
      this.set({ error: { kind: 'too_many_sharers' } });
      return;
    }
    try {
      await room.setScreenShareEnabled(true, withAudio);
    } catch (error) {
      if (this.room !== room) {
        await room.disconnect().catch(() => undefined);
        return;
      }
      // Cancelling the picker looks like a denied permission: that is not an error to show.
      const cancelled = error instanceof MediaFailureError && error.kind === 'permission_denied';
      log.warn('share', cancelled ? 'cancelled or denied' : 'failed', errorData(error));
      this.set({ sharing: false, error: cancelled ? this.state.error : { kind: 'share_failed' } });
      return;
    }
    if (this.room !== room) {
      await room.disconnect().catch(() => undefined);
      return;
    }
    log.info('share', 'sharing');
    this.set({ sharing: true, error: null });
    this.refresh(room);
  }

  async stopShare(): Promise<void> {
    const room = this.room;
    if (!room || !this.state.sharing) return;
    this.stoppingShare = true;
    try {
      await room.setScreenShareEnabled(false);
    } catch {
      // Nothing more can be done; the share is treated as stopped.
    } finally {
      this.stoppingShare = false;
    }
    if (this.room !== room) return;
    this.set({ sharing: false });
    this.refresh(room);
  }

  watchShare(participantId: string): void {
    const room = this.room;
    if (!room) return;
    const { watching, participants } = this.state;
    if (watching.includes(participantId)) return;
    if (!participants.some((p) => p.id === participantId && !p.isLocal && p.shareAvailable)) return;
    if (watching.length >= MAX_WATCHED_SHARES) {
      this.set({ error: { kind: 'watch_limit' } });
      return;
    }
    room.setShareSubscribed(participantId, true);
    this.set({ watching: [...watching, participantId], error: null });
    this.refresh(room);
  }

  unwatchShare(participantId: string): void {
    const room = this.room;
    if (!room || !this.state.watching.includes(participantId)) return;
    room.setShareSubscribed(participantId, false);
    this.autoWatched = true; // do not bring it back by itself
    this.set({ watching: this.state.watching.filter((id) => id !== participantId) });
    this.refresh(room);
  }

  /** Takes a fresh snapshot, drops watches whose share is gone, and auto-watches the first share. */
  private refresh(room: RoomLike): void {
    const participants = room.snapshotParticipants();
    const available = new Set(
      participants.filter((p) => !p.isLocal && p.shareAvailable).map((p) => p.id),
    );
    let watching = this.state.watching.filter((id) => available.has(id));
    // Let go of a share that ended: if it starts again it is not received until it is watched.
    for (const id of this.state.watching) {
      if (!available.has(id)) room.setShareSubscribed(id, false);
    }
    if (available.size === 0) this.autoWatched = false;
    else if (!this.autoWatched && watching.length === 0) {
      const first = [...available][0];
      if (first !== undefined) {
        this.autoWatched = true;
        room.setShareSubscribed(first, true);
        watching = [first];
      }
    }
    const unchanged =
      watching.length === this.state.watching.length &&
      watching.every((id, i) => id === this.state.watching[i]);
    const media = room.localMedia();
    // Your mic and camera follow the room: the host can mute you or turn cameras off.
    const cameraBlocked = !media.cameraAllowed && this.state.cameraAllowed;
    const micBlocked = !media.micAllowed && this.state.micAllowed;
    const next: Partial<CallState> = {
      micEnabled: media.micEnabled,
      micAllowed: media.micAllowed,
      cameraEnabled: media.cameraEnabled,
      cameraAllowed: media.cameraAllowed,
      participants: keepSame(
        this.state.participants,
        participants.map((p) =>
          watching.includes(p.id) || p.shareTrack === null ? p : { ...p, shareTrack: null },
        ),
      ),
      // The SDK keeps a share's track until its unsubscribe event arrives, so only watched shares show one.
      ...(unchanged ? {} : { watching }),
    };
    // LiveKit reports many events that change nothing shown: the call view is not drawn for those.
    if (!sameFields(this.state, next)) this.set(next);
    // Let go of the camera device; the server may have only unpublished the track.
    if (cameraBlocked) void this.setMedia('camera', false);
    if (micBlocked) void this.setMedia('microphone', false);
  }

  private shareEnded(room: RoomLike): void {
    if (this.room !== room || this.stoppingShare || !this.state.sharing) return;
    log.warn('share', 'ended by itself (the system or the shared window ended it)');
    this.set({ sharing: false, error: { kind: 'share_ended' } });
    this.refresh(room);
  }

  private async setMedia(device: MediaDevice, enabled: boolean): Promise<void> {
    const room = this.room;
    if (!room) return;
    // The host turned microphones or cameras off: not an error, the button explains it.
    if (device === 'microphone' && enabled && !this.state.micAllowed) return;
    if (device === 'camera' && enabled && !this.state.cameraAllowed) return;
    const flag = device === 'microphone' ? 'micEnabled' : 'cameraEnabled';
    if (!enabled) this.switchingOff.add(device);
    try {
      if (device === 'microphone') await room.setMicrophoneEnabled(enabled);
      else await room.setCameraEnabled(enabled);
      if (this.room !== room) {
        // Left while the device was starting: make sure whatever just started is stopped.
        await room.disconnect().catch(() => undefined);
        return;
      }
      this.set({
        [flag]: enabled,
        error: this.state.error?.device === device ? null : this.state.error,
      });
      this.refresh(room);
    } catch (error) {
      if (this.room !== room) {
        await room.disconnect().catch(() => undefined);
        return;
      }
      const kind = error instanceof MediaFailureError ? error.kind : 'unknown';
      this.set({ [flag]: false, error: { kind, device } });
    } finally {
      this.switchingOff.delete(device);
    }
  }

  /** A device that was sending stopped by itself: unplugged, or another app took it (Q-20). */
  private deviceEnded(room: RoomLike, device: MediaDevice): void {
    if (this.room !== room || this.switchingOff.has(device)) return;
    log.warn('media', 'device ended by itself', { device });
    const flag = device === 'microphone' ? 'micEnabled' : 'cameraEnabled';
    if (!this.state[flag]) return;
    this.set({ [flag]: false, error: { kind: 'device_lost', device } });
    this.refresh(room);
  }

  private async connectionLost(room: RoomLike, kind: CallErrorKind): Promise<void> {
    if (this.room !== room) return;
    log.warn('call', 'connection lost', { kind });
    const { micEnabled, cameraEnabled } = this.state;
    const params = this.params;
    const generation = this.generation;
    await this.teardown();
    if (generation !== this.generation) return; // left meanwhile
    if (kind !== 'connection_lost' || !params) {
      this.set(this.fresh({ status: 'disconnected', error: { kind } }));
      return;
    }
    await this.rejoin(params, micEnabled, cameraEnabled);
  }

  /**
   * The client's own reconnect gave up: ask for a fresh token and connect again, at most
   * REJOIN_DELAYS_MS.length times with growing waits. Signed-in people keep their identity; a
   * guest gets a new one (the old one has already left the server, so no second seat is held).
   */
  private async rejoin(params: JoinParams, mic: boolean, camera: boolean): Promise<void> {
    const generation = ++this.generation;
    this.rejoining = true;
    this.set(this.fresh({ status: 'reconnecting' }));
    for (const delay of this.deps.rejoinDelaysMs ?? REJOIN_DELAYS_MS) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (generation !== this.generation) return;
      log.info('call', 'rejoining', { delay });
      const result = await this.establish(params, generation);
      if (result === 'aborted') return;
      if (result === 'ok') {
        await this.startMedia(generation, mic, camera);
        return;
      }
      await this.teardown();
      if (generation !== this.generation) return;
      if (!result.retry) {
        this.set(this.fresh({ status: 'disconnected', error: { kind: result.kind } }));
        return;
      }
    }
    this.set(this.fresh({ status: 'disconnected', error: { kind: 'connection_lost' } }));
  }

  private fail(kind: CallErrorKind): void {
    void this.teardown();
    this.set(this.fresh({ status: 'failed', error: { kind } satisfies CallError }));
  }

  /** Removes listeners first, then leaves the room (which stops every local track). */
  private async teardown(): Promise<void> {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
    this.chatStore.detach();
    const room = this.room;
    this.room = null;
    if (room) await room.disconnect().catch(() => undefined);
  }

  private set(partial: Partial<CallState>): void {
    const next = { ...this.state, ...partial };
    if (partial.error && partial.error !== this.state.error) {
      next.errorSeq = (this.state.errorSeq ?? 0) + 1;
    }
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }
}
