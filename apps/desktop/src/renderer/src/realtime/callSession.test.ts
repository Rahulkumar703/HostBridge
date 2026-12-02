import { describe, expect, it, vi } from 'vitest';
import { CallSession } from './callSession';
import { TokenError } from './tokenClient';
import {
  MediaFailureError,
  type MediaDevice,
  type MediaFailureKind,
  type ParticipantView,
  type RoomLike,
  type RoomStatusEvent,
} from './types';

const params = {
  apiUrl: 'http://127.0.0.1:8787',
  livekitUrl: 'ws://127.0.0.1:7880',
  code: 'ABCDEFGHJK',
  displayName: 'Rahul',
};
const TOKEN = { token: 'jwt', url: 'ws://127.0.0.1:7880' };

const view = (id: string, isLocal = false): ParticipantView => ({
  id,
  name: id,
  isLocal,
  videoTrack: null,
  audioTrack: null,
});

class FakeRoom implements RoomLike {
  calls: string[] = [];
  changeListeners = new Set<() => void>();
  statusListeners = new Set<(event: RoomStatusEvent) => void>();
  deviceListeners = new Set<(device: MediaDevice) => void>();
  micGate: Promise<void> | null = null;
  /** Like the real SDK: switching a device off ends its track, which emits "ended". */
  endsOnDisable = false;
  participants: ParticipantView[] = [view('me', true)];
  connectError: Error | null = null;
  connectGate: Promise<void> | null = null;
  micFailure: MediaFailureKind | null = null;
  cameraFailure: MediaFailureKind | null = null;

  async connect(url: string): Promise<void> {
    this.calls.push(`connect:${url}`);
    if (this.connectGate) await this.connectGate;
    if (this.connectError) throw this.connectError;
  }
  async disconnect(): Promise<void> {
    this.calls.push('disconnect');
  }
  async setMicrophoneEnabled(enabled: boolean): Promise<void> {
    this.calls.push(`mic:${enabled}`);
    if (this.micGate) await this.micGate;
    if (enabled && this.micFailure) throw new MediaFailureError(this.micFailure);
    if (!enabled && this.endsOnDisable) this.emitDeviceEnded('microphone');
  }
  async setCameraEnabled(enabled: boolean): Promise<void> {
    this.calls.push(`camera:${enabled}`);
    if (enabled && this.cameraFailure) throw new MediaFailureError(this.cameraFailure);
  }
  snapshotParticipants(): ParticipantView[] {
    return this.participants;
  }
  onChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }
  onStatus(listener: (event: RoomStatusEvent) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }
  onDeviceEnded(listener: (device: MediaDevice) => void): () => void {
    this.deviceListeners.add(listener);
    return () => this.deviceListeners.delete(listener);
  }
  emitDeviceEnded(device: MediaDevice): void {
    for (const listener of [...this.deviceListeners]) listener(device);
  }
  emitChange(): void {
    for (const listener of [...this.changeListeners]) listener();
  }
  emitStatus(event: RoomStatusEvent): void {
    for (const listener of [...this.statusListeners]) listener(event);
  }
}

function setup(configure: (room: FakeRoom) => void = () => undefined) {
  const room = new FakeRoom();
  configure(room);
  const createRoom = vi.fn(() => room);
  const fetchToken = vi.fn(async () => TOKEN);
  const session = new CallSession({ createRoom, fetchToken });
  return { room, createRoom, fetchToken, session };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('CallSession.join', () => {
  it('connects, then enables the microphone before the camera (audio first)', async () => {
    const { room, session, fetchToken } = setup();
    const statuses: string[] = [];
    session.subscribe(() => statuses.push(session.getState().status));

    await session.join(params);

    expect(fetchToken).toHaveBeenCalledWith(
      expect.objectContaining({
        apiUrl: params.apiUrl,
        code: params.code,
        displayName: params.displayName,
      }),
    );
    expect(room.calls).toEqual(['connect:ws://127.0.0.1:7880', 'mic:true', 'camera:true']);
    expect(statuses[0]).toBe('connecting');
    expect(session.getState()).toMatchObject({
      status: 'connected',
      micEnabled: true,
      cameraEnabled: true,
      error: null,
    });
    expect(session.getState().participants).toHaveLength(1);
  });

  it('ignores a second join while already in a call', async () => {
    const { session, createRoom } = setup();
    await session.join(params);
    await session.join(params);
    expect(createRoom).toHaveBeenCalledTimes(1);
  });

  it('fails with token_rejected when the server rejects the request, without creating a room', async () => {
    const { createRoom, session, fetchToken } = setup();
    fetchToken.mockRejectedValueOnce(new TokenError('rejected'));
    await session.join(params);
    expect(session.getState()).toMatchObject({
      status: 'failed',
      error: { kind: 'token_rejected' },
    });
    expect(createRoom).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'signed_out'],
    [403, 'removed'],
    [404, 'token_rejected'],
    [409, 'room_full'],
    [429, 'rate_limited'],
  ])('maps a %i answer to the %s message', async (status, kind) => {
    const { session, fetchToken } = setup();
    fetchToken.mockRejectedValueOnce(new TokenError('rejected', status));
    await session.join(params);
    expect(session.getState()).toMatchObject({ status: 'failed', error: { kind } });
  });

  it('passes the access token on when signed in', async () => {
    const { session, fetchToken } = setup();
    await session.join({ ...params, accessToken: 'access-jwt' });
    expect(fetchToken).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'access-jwt' }));
  });

  it('tells a person who was removed, or whose room ended, why the call stopped', async () => {
    for (const [event, kind] of [
      ['removed', 'removed'],
      ['ended', 'room_ended'],
    ] as const) {
      const { room, session } = setup();
      await session.join(params);
      room.emitStatus(event);
      await flush();
      expect(session.getState()).toMatchObject({ status: 'disconnected', error: { kind } });
      expect(room.calls).toContain('disconnect');
    }
  });

  it('fails with token_unreachable on network trouble', async () => {
    const { session, fetchToken } = setup();
    fetchToken.mockRejectedValueOnce(new TokenError('unreachable'));
    await session.join(params);
    expect(session.getState().error).toEqual({ kind: 'token_unreachable' });
    expect(session.getState().status).toBe('failed');
  });

  it('cleans up when the connection to the call server fails', async () => {
    const { room, session } = setup((r) => {
      r.connectError = new Error('refused');
    });
    await session.join(params);
    await flush();
    expect(session.getState()).toMatchObject({
      status: 'failed',
      error: { kind: 'connect_failed' },
    });
    expect(room.calls).toContain('disconnect');
    expect(room.changeListeners.size).toBe(0);
    expect(room.statusListeners.size).toBe(0);
  });

  it('can join again after a failure', async () => {
    const { session, fetchToken } = setup();
    fetchToken.mockRejectedValueOnce(new TokenError('unreachable'));
    await session.join(params);
    await session.join(params);
    expect(session.getState().status).toBe('connected');
  });
});

describe('devices', () => {
  it('keeps the call running when the microphone is denied, and says so', async () => {
    const { room, session } = setup((r) => {
      r.micFailure = 'permission_denied';
    });
    await session.join(params);
    expect(session.getState()).toMatchObject({
      status: 'connected',
      micEnabled: false,
      cameraEnabled: true,
      error: { kind: 'permission_denied', device: 'microphone' },
    });
    expect(room.calls).toContain('camera:true'); // camera still tried
  });

  it('reports a microphone taken by another app (Q-20)', async () => {
    const { session } = setup((r) => {
      r.micFailure = 'device_in_use';
    });
    await session.join(params);
    expect(session.getState().error).toEqual({ kind: 'device_in_use', device: 'microphone' });
  });

  it('reports a missing camera and clears the message once the camera works', async () => {
    const { room, session } = setup((r) => {
      r.cameraFailure = 'no_device';
    });
    await session.join(params);
    expect(session.getState().error).toEqual({ kind: 'no_device', device: 'camera' });
    expect(session.getState().cameraEnabled).toBe(false);

    room.cameraFailure = null;
    await session.toggleCamera();
    expect(session.getState().cameraEnabled).toBe(true);
    expect(session.getState().error).toBeNull();
  });

  it('turns the microphone off and on', async () => {
    const { room, session } = setup();
    await session.join(params);
    await session.toggleMicrophone();
    expect(session.getState().micEnabled).toBe(false);
    await session.toggleMicrophone();
    expect(session.getState().micEnabled).toBe(true);
    expect(room.calls.filter((call) => call.startsWith('mic:'))).toEqual([
      'mic:true',
      'mic:false',
      'mic:true',
    ]);
  });

  it('shows an unknown device error as unknown', async () => {
    const { session } = setup((r) => {
      r.micFailure = 'unknown';
    });
    await session.join(params);
    expect(session.getState().error?.kind).toBe('unknown');
  });
});

describe('connection changes', () => {
  it('follows reconnecting and reconnected', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.emitStatus('reconnecting');
    expect(session.getState().status).toBe('reconnecting');
    room.emitStatus('reconnected');
    expect(session.getState().status).toBe('connected');
  });

  it('cleans up and reports a lost connection when the room disconnects by itself', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.emitStatus('disconnected');
    await flush();
    expect(session.getState()).toMatchObject({
      status: 'disconnected',
      micEnabled: false,
      cameraEnabled: false,
      error: { kind: 'connection_lost' },
    });
    expect(room.calls).toContain('disconnect');
    expect(room.changeListeners.size).toBe(0);
  });

  it('refreshes participants when the room reports a change', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.participants = [view('me', true), view('sam')];
    room.emitChange();
    expect(session.getState().participants.map((p) => p.id)).toEqual(['me', 'sam']);
  });
});

describe('CallSession.leave', () => {
  it('leaves the room, removes every listener and returns to idle', async () => {
    const { room, session } = setup();
    await session.join(params);
    await session.leave();
    expect(room.calls.filter((call) => call === 'disconnect')).toHaveLength(1);
    expect(room.changeListeners.size).toBe(0);
    expect(room.statusListeners.size).toBe(0);
    expect(session.getState()).toMatchObject({
      status: 'idle',
      micEnabled: false,
      cameraEnabled: false,
      participants: [],
    });
  });

  it('ignores room events that arrive after leaving', async () => {
    const { room, session } = setup();
    await session.join(params);
    await session.leave();
    room.participants = [view('late')];
    room.emitChange();
    room.emitStatus('disconnected');
    await flush();
    expect(session.getState().status).toBe('idle');
    expect(session.getState().participants).toEqual([]);
  });

  it('is safe to call twice', async () => {
    const { room, session } = setup();
    await session.join(params);
    await session.leave();
    await session.leave();
    expect(room.calls.filter((call) => call === 'disconnect')).toHaveLength(1);
  });

  it('cancels a join that is still waiting for the token', async () => {
    const { createRoom, session, fetchToken } = setup();
    let release: (value: typeof TOKEN) => void = () => undefined;
    let signal: AbortSignal | undefined;
    fetchToken.mockImplementationOnce(((args: { signal: AbortSignal }) => {
      signal = args.signal;
      return new Promise<typeof TOKEN>((resolve) => {
        release = resolve;
      });
    }) as never);

    const joining = session.join(params);
    expect(session.getState().status).toBe('connecting');
    await session.leave();
    expect(signal?.aborted).toBe(true);

    release(TOKEN); // the token arrives too late
    await joining;
    expect(createRoom).not.toHaveBeenCalled();
    expect(session.getState().status).toBe('idle');
  });

  it('releases the room when leaving while the connection is still being made', async () => {
    let open: () => void = () => undefined;
    const { room, session } = setup((r) => {
      r.connectGate = new Promise<void>((resolve) => {
        open = resolve;
      });
    });
    const joining = session.join(params);
    await flush();
    await session.leave();
    open();
    await joining;
    await flush();
    expect(room.calls).not.toContain('mic:true');
    expect(room.calls).not.toContain('camera:true');
    expect(room.calls.filter((call) => call === 'disconnect').length).toBeGreaterThanOrEqual(1);
    expect(session.getState().status).toBe('idle');
  });
});

describe('safety checks from the security review', () => {
  it('refuses a token that points at a different call server', async () => {
    const { createRoom, session, fetchToken } = setup();
    fetchToken.mockResolvedValueOnce({ token: 'jwt', url: 'wss://evil.example.com' });
    await session.join(params);
    expect(session.getState()).toMatchObject({
      status: 'failed',
      error: { kind: 'connect_failed' },
    });
    expect(createRoom).not.toHaveBeenCalled();
  });

  it('accepts a token for the same server even with a different path', async () => {
    const { session, fetchToken } = setup();
    fetchToken.mockResolvedValueOnce({ token: 'jwt', url: 'ws://127.0.0.1:7880/some/path' });
    await session.join(params);
    expect(session.getState().status).toBe('connected');
  });

  it('stops a device that finishes starting after the user already left', async () => {
    let open: () => void = () => undefined;
    const { room, session } = setup((r) => {
      r.micGate = new Promise<void>((resolve) => {
        open = resolve;
      });
    });
    const joining = session.join(params);
    await flush();
    expect(room.calls).toContain('mic:true'); // the microphone is still starting
    await session.leave();
    const disconnectsBefore = room.calls.filter((call) => call === 'disconnect').length;

    open(); // the microphone finishes starting after leaving
    await joining;
    await flush();
    const disconnectsAfter = room.calls.filter((call) => call === 'disconnect').length;
    expect(disconnectsAfter).toBeGreaterThan(disconnectsBefore); // stopped again, not left running
    expect(session.getState().status).toBe('idle');
    expect(room.calls).not.toContain('camera:true');
  });
});

describe('device lost during a call (Q-20)', () => {
  it('shows a message and marks the microphone off when it stops by itself', async () => {
    const { room, session } = setup();
    await session.join(params);
    expect(session.getState().micEnabled).toBe(true);
    room.emitDeviceEnded('microphone');
    expect(session.getState()).toMatchObject({
      status: 'connected',
      micEnabled: false,
      cameraEnabled: true,
      error: { kind: 'device_lost', device: 'microphone' },
    });
  });

  it('does not treat turning a device off yourself as an error', async () => {
    const { room, session } = setup((r) => {
      r.endsOnDisable = true;
    });
    await session.join(params);
    await session.toggleMicrophone();
    expect(session.getState()).toMatchObject({ micEnabled: false, error: null });
    expect(room.deviceListeners.size).toBe(1); // still listening for real losses
  });

  it('ignores a device that was already off, and events after leaving', async () => {
    const { room, session } = setup();
    await session.join(params);
    await session.toggleCamera();
    room.emitDeviceEnded('camera'); // it was already off
    expect(session.getState().error).toBeNull();
    await session.leave();
    expect(room.deviceListeners.size).toBe(0);
  });
});

describe('subscription', () => {
  it('notifies listeners and stops after unsubscribe', async () => {
    const { session } = setup();
    const listener = vi.fn();
    const unsubscribe = session.subscribe(listener);
    await session.join(params);
    const calls = listener.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    unsubscribe();
    await session.leave();
    expect(listener.mock.calls.length).toBe(calls);
  });

  it('returns the same state object while nothing changes', () => {
    const { session } = setup();
    expect(session.getState()).toBe(session.getState());
  });
});
