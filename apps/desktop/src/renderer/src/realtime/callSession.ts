import type { TokenResponse } from '@hostbridge/shared';
import {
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
    signal: AbortSignal;
  }): Promise<TokenResponse>;
}

export interface JoinParams {
  apiUrl: string;
  /** The call server the app is configured for. A token that points elsewhere is refused. */
  livekitUrl: string;
  code: string;
  displayName: string;
}

/** What the screens use. The real implementation is CallSession; tests use fakes. */
export interface CallSessionApi {
  subscribe(listener: () => void): () => void;
  getState(): CallState;
  join(params: JoinParams): Promise<void>;
  leave(): Promise<void>;
  toggleMicrophone(): Promise<void>;
  toggleCamera(): Promise<void>;
}

const INITIAL: CallState = {
  status: 'idle',
  micEnabled: false,
  cameraEnabled: false,
  participants: [],
  error: null,
};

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
        signal: abort.signal,
      });
    } catch (error) {
      if (generation !== this.generation) return;
      this.fail(
        error instanceof TokenError && error.kind === 'rejected'
          ? 'token_rejected'
          : 'token_unreachable',
      );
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
        if (this.room === room) this.set({ participants: room.snapshotParticipants() });
      }),
      room.onStatus((event) => {
        if (this.room !== room) return;
        if (event === 'reconnecting') this.set({ status: 'reconnecting' });
        else if (event === 'reconnected') this.set({ status: 'connected', error: null });
        else void this.connectionLost(room);
      }),
      room.onDeviceEnded((device) => this.deviceEnded(room, device)),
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

    this.set({ status: 'connected', participants: room.snapshotParticipants() });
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
        participants: room.snapshotParticipants(),
        error: this.state.error?.device === device ? null : this.state.error,
      });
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
    this.set({
      [flag]: false,
      participants: room.snapshotParticipants(),
      error: { kind: 'device_lost', device },
    });
  }

  private async connectionLost(room: RoomLike): Promise<void> {
    if (this.room !== room) return;
    await this.teardown();
    this.set({ ...INITIAL, status: 'disconnected', error: { kind: 'connection_lost' } });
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
