import type { TokenResponse } from '@hostbridge/shared';
import {
  MAX_SHARERS,
  MAX_WATCHED_SHARES,
  MediaFailureError,
  type CallError,
  type CallErrorKind,
  type CallState,
  type MediaDevice,
  type RoomLike,
} from './types';
import { TokenError } from './tokenClient';

export interface CallSessionDeps {
  createRoom(): RoomLike;
  fetchToken(args: {
    apiUrl: string;
    code: string;
    displayName: string;
    accessToken?: string;
    signal: AbortSignal;
  }): Promise<TokenResponse>;
}

export interface JoinParams {
  apiUrl: string;
  /** The call server the app is configured for. A token that points elsewhere is refused. */
  livekitUrl: string;
  code: string;
  displayName: string;
  /** Set when signed in: the person joins as their account. */
  accessToken?: string;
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
  startShare(): Promise<void>;
  stopShare(): Promise<void>;
  /** Starts watching a remote share. A third at once is refused with error 'watch_limit'. */
  watchShare(participantId: string): void;
  unwatchShare(participantId: string): void;
}

const INITIAL: CallState = {
  status: 'idle',
  micEnabled: false,
  cameraEnabled: false,
  sharing: false,
  watching: [],
  participants: [],
  error: null,
};

/** Maps a failed token request to what the person should be told. */
function tokenFailure(error: unknown): CallErrorKind {
  if (!(error instanceof TokenError) || error.kind !== 'rejected') return 'token_unreachable';
  switch (error.status) {
    case 401:
      return 'signed_out';
    case 403:
      return 'removed';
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

  constructor(private readonly deps: CallSessionDeps) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): CallState => this.state;

  async join(params: JoinParams): Promise<void> {
    const { status } = this.state;
    if (status !== 'idle' && status !== 'failed' && status !== 'disconnected') {
      return; // already in a call or joining
    }
    const generation = ++this.generation;
    const abort = new AbortController();
    this.abort = abort;
    this.set({ ...INITIAL, status: 'connecting' });

    let token: TokenResponse;
    try {
      token = await this.deps.fetchToken({
        apiUrl: params.apiUrl,
        code: params.code,
        displayName: params.displayName,
        ...(params.accessToken ? { accessToken: params.accessToken } : {}),
        signal: abort.signal,
      });
    } catch (error) {
      if (generation !== this.generation) return;
      this.fail(tokenFailure(error));
      return;
    }
    if (generation !== this.generation) return;

    // Only connect to the call server this app is configured for, whatever the API says.
    if (!sameOrigin(token.url, params.livekitUrl)) {
      this.fail('connect_failed');
      return;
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
    } catch {
      if (generation !== this.generation) {
        await room.disconnect().catch(() => undefined);
        return;
      }
      this.fail('connect_failed');
      return;
    }
    if (generation !== this.generation) {
      await room.disconnect().catch(() => undefined);
      return;
    }

    this.set({ status: 'connected' });
    this.refresh(room);
    // Audio first: the microphone is enabled before the camera. A device that cannot be used
    // leaves the call running (you can still hear and see others) and shows a clear message.
    await this.setDevice('microphone', true);
    if (generation === this.generation) await this.setDevice('camera', true);
  }

  async leave(): Promise<void> {
    this.generation++;
    this.abort?.abort();
    this.abort = null;
    await this.teardown();
    this.set({ ...INITIAL });
  }

  async toggleMicrophone(): Promise<void> {
    await this.setDevice('microphone', !this.state.micEnabled);
  }

  async toggleCamera(): Promise<void> {
    await this.setDevice('camera', !this.state.cameraEnabled);
  }

  async startShare(): Promise<void> {
    const room = this.room;
    if (!room || this.state.sharing || this.state.status !== 'connected') return;
    if (this.state.participants.filter((p) => p.shareAvailable).length >= MAX_SHARERS) {
      this.set({ error: { kind: 'too_many_sharers' } });
      return;
    }
    try {
      await room.setScreenShareEnabled(true);
    } catch (error) {
      if (this.room !== room) {
        await room.disconnect().catch(() => undefined);
        return;
      }
      // Cancelling the picker looks like a denied permission: that is not an error to show.
      const cancelled = error instanceof MediaFailureError && error.kind === 'permission_denied';
      this.set({ sharing: false, error: cancelled ? this.state.error : { kind: 'share_failed' } });
      return;
    }
    if (this.room !== room) {
      await room.disconnect().catch(() => undefined);
      return;
    }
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
    this.set({
      participants: participants.map((p) =>
        watching.includes(p.id) || p.shareTrack === null ? p : { ...p, shareTrack: null },
      ),
      // The SDK keeps a share's track until its unsubscribe event arrives, so only watched shares show one.
      ...(unchanged ? {} : { watching }),
    });
  }

  private shareEnded(room: RoomLike): void {
    if (this.room !== room || this.stoppingShare || !this.state.sharing) return;
    this.set({ sharing: false, error: { kind: 'share_ended' } });
    this.refresh(room);
  }

  private async setDevice(device: MediaDevice, enabled: boolean): Promise<void> {
    const room = this.room;
    if (!room) return;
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
    const flag = device === 'microphone' ? 'micEnabled' : 'cameraEnabled';
    if (!this.state[flag]) return;
    this.set({ [flag]: false, error: { kind: 'device_lost', device } });
    this.refresh(room);
  }

  private async connectionLost(room: RoomLike, kind: CallErrorKind): Promise<void> {
    if (this.room !== room) return;
    await this.teardown();
    this.set({ ...INITIAL, status: 'disconnected', error: { kind } });
  }

  private fail(kind: CallErrorKind): void {
    void this.teardown();
    this.set({ ...INITIAL, status: 'failed', error: { kind } satisfies CallError });
  }

  /** Removes listeners first, then leaves the room (which stops every local track). */
  private async teardown(): Promise<void> {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
    const room = this.room;
    this.room = null;
    if (room) await room.disconnect().catch(() => undefined);
  }

  private set(partial: Partial<CallState>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of [...this.listeners]) listener();
  }
}
