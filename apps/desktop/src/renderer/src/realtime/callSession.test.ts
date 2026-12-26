import { describe, expect, it, vi } from 'vitest';
import { CallSession } from './callSession';
import { CHAT_TOPIC, encodeChatMessage } from '@hostbridge/shared';
import { TokenError } from './tokenClient';
import {
  MediaFailureError,
  RoomFullError,
  type DeviceKind,
  type LocalMedia,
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
  shareAvailable: false,
  shareTrack: null,
  shareAudioTrack: null,
});
const sharer = (id: string): ParticipantView => ({ ...view(id), shareAvailable: true });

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
  shareFailure: MediaFailureKind | null = null;
  shareEndedListeners = new Set<() => void>();
  subscriptions: string[] = [];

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
    this.media = { ...this.media, micEnabled: enabled };
    if (!enabled && this.endsOnDisable) this.emitDeviceEnded('microphone');
  }
  async setCameraEnabled(enabled: boolean): Promise<void> {
    this.calls.push(`camera:${enabled}`);
    if (enabled && this.cameraFailure) throw new MediaFailureError(this.cameraFailure);
    this.media = { ...this.media, cameraEnabled: enabled };
  }
  deviceFailure = false;
  async switchDevice(kind: DeviceKind, deviceId: string): Promise<void> {
    this.calls.push(`switch:${kind}:${deviceId}`);
    if (this.deviceFailure) throw new MediaFailureError('unknown');
  }
  shareAudio: Array<boolean | undefined> = [];
  async setScreenShareEnabled(enabled: boolean, withAudio?: boolean): Promise<void> {
    this.calls.push(`share:${enabled}`);
    if (enabled) this.shareAudio.push(withAudio);
    if (enabled && this.shareFailure) throw new MediaFailureError(this.shareFailure);
  }
  setShareSubscribed(id: string, subscribed: boolean): void {
    this.subscriptions.push(`${subscribed ? '+' : '-'}${id}`);
  }
  onShareEnded(listener: () => void): () => void {
    this.shareEndedListeners.add(listener);
    return () => this.shareEndedListeners.delete(listener);
  }
  snapshotParticipants(): ParticipantView[] {
    return this.participants;
  }
  media: LocalMedia = {
    micEnabled: false,
    micAllowed: true,
    cameraEnabled: false,
    cameraAllowed: true,
  };
  localMedia(): LocalMedia {
    return this.media;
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
  sent: Array<{ topic: string; bytes: Uint8Array }> = [];
  dataListeners = new Set<Parameters<RoomLike['onData']>[0]>();
  presenceListeners = new Set<Parameters<RoomLike['onPresence']>[0]>();
  joined: number[] = [1000];
  async sendData(topic: string, bytes: Uint8Array): Promise<void> {
    this.sent.push({ topic, bytes });
  }
  onData(listener: Parameters<RoomLike['onData']>[0]): () => void {
    this.dataListeners.add(listener);
    return () => this.dataListeners.delete(listener);
  }
  onPresence(listener: Parameters<RoomLike['onPresence']>[0]): () => void {
    this.presenceListeners.add(listener);
    return () => this.presenceListeners.delete(listener);
  }
  joinTimes(): number[] {
    return this.joined;
  }
  joiners(): Array<{ name: string; joinedAt: number }> {
    return this.joined.map((joinedAt) => ({ name: 'me', joinedAt }));
  }
  metadataText = '';
  metadataListeners = new Set<(metadata: string) => void>();
  metadata(): string {
    return this.metadataText;
  }
  onMetadata(listener: (metadata: string) => void): () => void {
    this.metadataListeners.add(listener);
    return () => this.metadataListeners.delete(listener);
  }
  emitDeviceEnded(device: MediaDevice): void {
    // An ended track no longer counts as on (the real adapter checks readyState).
    this.media = {
      ...this.media,
      [device === 'microphone' ? 'micEnabled' : 'cameraEnabled']: false,
    };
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
  const session = new CallSession({ createRoom, fetchToken, rejoinDelaysMs: [0, 0, 0] });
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

  it('shows the locked-room message for a 403 room_locked, not the removed one, and does not retry', async () => {
    const { session, fetchToken, createRoom } = setup();
    fetchToken.mockRejectedValueOnce(new TokenError('rejected', 403, 'room_locked'));
    await session.join(params);
    expect(session.getState()).toMatchObject({ status: 'failed', error: { kind: 'room_locked' } });
    expect(fetchToken).toHaveBeenCalledTimes(1);
    expect(createRoom).not.toHaveBeenCalled();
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

  it('cleans up and reports a lost connection after three failed rejoin tries', async () => {
    const { room, session, fetchToken } = setup();
    await session.join(params);
    fetchToken.mockRejectedValue(new TokenError('unreachable'));
    room.emitStatus('disconnected');
    await vi.waitFor(() => expect(session.getState().status).toBe('disconnected'));
    expect(fetchToken).toHaveBeenCalledTimes(4); // join + 3 tries
    expect(session.getState()).toMatchObject({
      status: 'disconnected',
      micEnabled: false,
      cameraEnabled: false,
      error: { kind: 'connection_lost' },
    });
    expect(room.calls).toContain('disconnect');
    expect(room.changeListeners.size).toBe(0);
  });

  it('rejoins with a fresh token after a lost connection and restores mic and camera', async () => {
    const { room, session, fetchToken, createRoom } = setup();
    await session.join(params);
    room.emitStatus('disconnected');
    await vi.waitFor(() => expect(createRoom).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(session.getState().cameraEnabled).toBe(true));
    expect(fetchToken).toHaveBeenCalledTimes(2);
    expect(session.getState()).toMatchObject({
      status: 'connected',
      micEnabled: true,
      error: null,
    });
  });

  it('rejoins with the present sign-in, not the one of the start (it lasts 15 minutes)', async () => {
    const { room, session, fetchToken, createRoom } = setup();
    let current = 'first';
    await session.join({ ...params, accessToken: 'first', getAccessToken: async () => current });
    expect(fetchToken).toHaveBeenLastCalledWith(expect.objectContaining({ accessToken: 'first' }));
    current = 'renewed';
    room.emitStatus('disconnected');
    await vi.waitFor(() => expect(createRoom).toHaveBeenCalledTimes(2));
    expect(fetchToken).toHaveBeenLastCalledWith(
      expect.objectContaining({ accessToken: 'renewed' }),
    );
  });

  it('does not rejoin after being removed or when the room ended', async () => {
    const { room, session, fetchToken } = setup();
    await session.join(params);
    room.emitStatus('removed');
    await flush();
    expect(session.getState()).toMatchObject({
      status: 'disconnected',
      error: { kind: 'removed' },
    });
    expect(fetchToken).toHaveBeenCalledTimes(1);
  });

  it('stops rejoining when the person leaves meanwhile', async () => {
    const { room, session, fetchToken } = setup();
    await session.join(params);
    room.emitStatus('disconnected');
    await session.leave();
    await flush();
    expect(fetchToken).toHaveBeenCalledTimes(1);
    expect(session.getState().status).toBe('idle');
  });

  it('shows room_full when the media server refuses a full room', async () => {
    const { session } = setup((room) => {
      room.connectError = new RoomFullError();
    });
    await session.join(params);
    expect(session.getState()).toMatchObject({ status: 'failed', error: { kind: 'room_full' } });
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

describe('screen sharing', () => {
  it('starts and stops your share', async () => {
    const { room, session } = setup();
    await session.join(params);
    await session.startShare();
    expect(session.getState().sharing).toBe(true);
    await session.stopShare();
    expect(session.getState().sharing).toBe(false);
    expect(room.calls.filter((c) => c.startsWith('share:'))).toEqual(['share:true', 'share:false']);
    expect(session.getState().error).toBeNull();
  });

  it('shares computer sound by default and without it when asked not to', async () => {
    const { room, session } = setup();
    await session.join(params);
    await session.startShare();
    await session.stopShare();
    await session.startShare(false);
    expect(room.shareAudio).toEqual([true, false]);
  });

  it('refuses a fourth sharer with a clear error and does not ask for capture', async () => {
    const { room, session } = setup((r) => {
      r.participants = [view('me', true), sharer('a'), sharer('b'), sharer('c')];
    });
    await session.join(params);
    await session.startShare();
    expect(session.getState()).toMatchObject({
      sharing: false,
      error: { kind: 'too_many_sharers' },
    });
    expect(room.calls).not.toContain('share:true');
  });

  it('lets a third person share when two already do', async () => {
    const { session } = setup((r) => {
      r.participants = [view('me', true), sharer('a'), sharer('b')];
    });
    await session.join(params);
    await session.startShare();
    expect(session.getState().sharing).toBe(true);
  });

  it('stays quiet when the person cancels the picker, and reports other failures', async () => {
    const { room, session } = setup((r) => {
      r.shareFailure = 'permission_denied';
    });
    await session.join(params);
    await session.startShare();
    expect(session.getState()).toMatchObject({ sharing: false, error: null });
    room.shareFailure = 'unknown';
    await session.startShare();
    expect(session.getState().error).toEqual({ kind: 'share_failed' });
  });

  it('shows a message when the OS ends the capture, but not when you stop it yourself', async () => {
    const { room, session } = setup();
    await session.join(params);
    await session.startShare();
    for (const listener of [...room.shareEndedListeners]) listener();
    expect(session.getState()).toMatchObject({ sharing: false, error: { kind: 'share_ended' } });

    await session.startShare();
    expect(session.getState().error).toBeNull();
    await session.stopShare();
    for (const listener of [...room.shareEndedListeners]) listener();
    expect(session.getState().error).toBeNull();
  });

  it('stops sharing and removes the share listener when leaving', async () => {
    const { room, session } = setup();
    await session.join(params);
    await session.startShare();
    await session.leave();
    expect(room.calls).toContain('disconnect'); // disconnect stops the local share track
    expect(room.shareEndedListeners.size).toBe(0);
    expect(session.getState()).toMatchObject({ sharing: false, watching: [] });
  });

  it('auto-watches only the first share, and lets you add one more', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.participants = [view('me', true), sharer('a')];
    room.emitChange();
    expect(session.getState().watching).toEqual(['a']);
    room.participants = [view('me', true), sharer('a'), sharer('b'), sharer('c')];
    room.emitChange();
    expect(session.getState().watching).toEqual(['a']);
    session.watchShare('b');
    expect(session.getState().watching).toEqual(['a', 'b']);
    expect(room.subscriptions).toEqual(['+a', '+b']);
  });

  it('refuses a third watched share with a flag the screen can show', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.participants = [view('me', true), sharer('a'), sharer('b'), sharer('c')];
    room.emitChange();
    session.watchShare('b');
    session.watchShare('c');
    expect(session.getState().watching).toEqual(['a', 'b']);
    expect(session.getState().error).toEqual({ kind: 'watch_limit' });
    expect(room.subscriptions).not.toContain('+c');
  });

  it('never exposes a share track for a share that is not being watched', async () => {
    const { room, session } = setup();
    await session.join(params);
    const track = { attach: () => undefined, detach: () => undefined } as never;
    // The SDK keeps the old track on the publication until the unsubscribe event arrives.
    room.participants = [view('me', true), { ...sharer('a'), shareTrack: track }];
    room.emitChange();
    session.unwatchShare('a');
    const shown = session.getState().participants.find((p) => p.id === 'a');
    expect(shown?.shareAvailable).toBe(true);
    expect(shown?.shareTrack).toBeNull();
  });

  it('lets go of a share that ended, so its sound does not come back unwatched', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.participants = [view('me', true), sharer('a'), sharer('b')];
    room.emitChange();
    session.watchShare('b');
    room.participants = [view('me', true), sharer('a'), view('b')];
    room.emitChange();
    expect(room.subscriptions).toEqual(['+a', '+b', '-b']);
  });

  it('does not redraw the call when an event changed nothing', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.participants = [view('me', true), view('a')];
    room.emitChange();
    const drawn = vi.fn();
    session.subscribe(drawn);
    const before = session.getState();
    room.participants = [view('me', true), view('a')]; // new objects, same facts
    room.emitChange();
    expect(drawn).not.toHaveBeenCalled();
    room.participants = [view('me', true), { ...view('a'), speakingRank: 0 }];
    room.emitChange();
    expect(drawn).toHaveBeenCalledTimes(1);
    expect(session.getState().participants[0]).toBe(before.participants[0]);
  });

  it('unwatching drops the subscription and does not auto-watch again', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.participants = [view('me', true), sharer('a')];
    room.emitChange();
    session.unwatchShare('a');
    room.emitChange();
    expect(session.getState().watching).toEqual([]);
    expect(room.subscriptions).toEqual(['+a', '-a']);
    session.watchShare('a');
    expect(session.getState().watching).toEqual(['a']);
  });

  it('forgets a watched share when the sharer stops, and ignores unknown or own shares', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.participants = [view('me', true), sharer('a')];
    room.emitChange();
    session.watchShare('ghost');
    session.watchShare('me');
    expect(session.getState().watching).toEqual(['a']);
    room.participants = [view('me', true), view('a')];
    room.emitChange();
    expect(session.getState().watching).toEqual([]);
  });
});

describe('CallSession devices and resolution', () => {
  it('lists devices with fallback labels and drops the communications alias', async () => {
    const session = new CallSession({
      createRoom: vi.fn(),
      fetchToken: vi.fn(),
      enumerateDevices: async () => [
        { deviceId: 'a', kind: 'audioinput', label: 'USB Mic' },
        { deviceId: 'communications', kind: 'audioinput', label: 'Comms' },
        { deviceId: 'b', kind: 'audioinput', label: '' },
        { deviceId: 's', kind: 'audiooutput', label: '' },
        { deviceId: 'c', kind: 'videoinput', label: '' },
      ],
    });
    expect(await session.listDevices()).toEqual({
      audioInputs: [
        { id: 'a', label: 'USB Mic' },
        { id: 'b', label: 'Microphone 2' },
      ],
      audioOutputs: [{ id: 's', label: 'Speaker 1' }],
      videoInputs: [{ id: 'c', label: 'Camera 1' }],
    });
  });

  it('stores choices before the call and applies them on join, before the mic starts', async () => {
    const { room, session } = setup();
    await session.setDevice('audioinput', 'm1');
    expect(session.getState().selectedDevices.audioInput).toBe('m1');
    await session.join(params);
    expect(room.calls).toEqual([
      'connect:ws://127.0.0.1:7880',
      'switch:audioinput:m1',
      'mic:true',
      'camera:true',
    ]);
  });

  it('keeps the choices after leaving', async () => {
    const { session } = setup();
    await session.setDevice('videoinput', 'cam');
    await session.join(params);
    await session.leave();
    expect(session.getState().selectedDevices.videoInput).toBe('cam');
  });

  it('switches live during a call', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.calls.length = 0;
    await session.setDevice('audiooutput', 'spk');
    expect(room.calls).toEqual(['switch:audiooutput:spk']);
    expect(session.getState()).toMatchObject({
      selectedDevices: { audioOutput: 'spk' },
      cameraEnabled: true,
    });
  });

  it('does not treat the camera ending during a quality restart as a lost device', async () => {
    const { room, session } = setup();
    await session.join(params);
    (room as RoomLike).setCameraQuality = async () => {
      room.emitDeviceEnded('camera');
      room.media = { ...room.media, cameraEnabled: true }; // the restart starts it again
    };
    await session.quality!.setCamera('high');
    expect(session.getState().error).toBeNull();
    expect(session.getState().cameraEnabled).toBe(true);
  });

  it('reports device_failed and keeps the old choice when a switch fails', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.deviceFailure = true;
    await session.setDevice('audioinput', 'gone');
    expect(session.getState().error).toEqual({ kind: 'device_failed' });
    expect(session.getState().selectedDevices.audioInput).toBeNull();
  });
});

describe('chat', () => {
  const hi = (text: string) => encodeChatMessage(text) as Uint8Array;

  it('receives messages, lists people already present, and sends on the chat topic', async () => {
    const { room, session } = setup((r) => (r.participants = [view('me', true), view('ann')]));
    await session.join(params);
    expect(session.chat.getSnapshot().items).toMatchObject([
      { kind: 'started' },
      { kind: 'present', name: 'ann' },
    ]);
    for (const l of room.dataListeners) l(CHAT_TOPIC, hi('hello'), { id: 'ann', name: 'ann' });
    expect(session.chat.getSnapshot()).toMatchObject({ unread: 1, meetingStartedAt: 1000 });
    expect(session.chat.getSnapshot().items[0]).toMatchObject({ kind: 'started', name: 'me' });
    await session.chat.send('yo');
    expect(room.sent[0]?.topic).toBe(CHAT_TOPIC);
    expect(session.chat.getSnapshot().items.at(-1)).toMatchObject({ isLocal: true, text: 'yo' });
  });

  it('clears the chat and removes its listeners on leave, and clears it on the next join', async () => {
    const { room, session } = setup();
    await session.join(params);
    for (const l of room.dataListeners) l(CHAT_TOPIC, hi('hello'), { id: 'ann', name: 'Ann' });
    await session.leave();
    expect(room.dataListeners.size).toBe(0);
    expect(room.presenceListeners.size).toBe(0);
    expect(room.metadataListeners.size).toBe(0);
    expect(session.chat.getSnapshot().items).toEqual([]);
  });

  it('keeps the chat while rejoining after a lost connection', async () => {
    const { room, session, createRoom } = setup();
    await session.join(params);
    for (const l of room.dataListeners) l(CHAT_TOPIC, hi('hello'), { id: 'ann', name: 'Ann' });
    room.emitStatus('disconnected');
    await vi.waitFor(() => expect(createRoom).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(session.getState().status).toBe('connected'));
    expect(session.chat.getSnapshot().items.map((i) => i.kind)).toEqual(['started', 'message']);
  });
});

describe('CallSession follows the room for your own mic and camera', () => {
  it('shows the mic as off when the server mutes it, and on again when it is unmuted', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.media = { ...room.media, micEnabled: true };
    room.emitChange();
    expect(session.getState().micEnabled).toBe(true);

    room.media = { ...room.media, micEnabled: false }; // host: Mute all
    room.emitChange();
    expect(session.getState().micEnabled).toBe(false);

    room.media = { ...room.media, micEnabled: true };
    room.emitChange();
    expect(session.getState().micEnabled).toBe(true);
  });

  it('stops the camera and blocks it when the host turns cameras off, without an error', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.media = { micEnabled: true, micAllowed: true, cameraEnabled: true, cameraAllowed: true };
    room.emitChange();
    room.calls.length = 0;

    room.media = { micEnabled: true, micAllowed: true, cameraEnabled: false, cameraAllowed: false };
    room.emitChange();
    expect(session.getState().cameraAllowed).toBe(false);
    expect(session.getState().cameraEnabled).toBe(false);
    expect(room.calls).toContain('camera:false'); // the device is released

    await session.toggleCamera();
    expect(room.calls).not.toContain('camera:true');
    expect(session.getState().error).toBeNull();
  });

  it('allows the camera again without turning it on by itself', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.media = { micEnabled: true, micAllowed: true, cameraEnabled: false, cameraAllowed: false };
    room.emitChange();
    room.calls.length = 0;
    room.media = { ...room.media, cameraAllowed: true };
    room.emitChange();
    expect(session.getState().cameraAllowed).toBe(true);
    expect(session.getState().cameraEnabled).toBe(false);
    expect(room.calls).not.toContain('camera:true');
    await session.toggleCamera();
    expect(room.calls).toContain('camera:true');
  });

  it('stops the microphone and blocks it when the host turns microphones off, without an error', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.media = { ...room.media, micEnabled: true };
    room.emitChange();
    room.calls.length = 0;

    room.media = { ...room.media, micEnabled: false, micAllowed: false };
    room.emitChange();
    expect(session.getState().micAllowed).toBe(false);
    expect(session.getState().micEnabled).toBe(false);
    expect(room.calls).toContain('mic:false'); // the device is released

    room.calls.length = 0;
    await session.toggleMicrophone();
    expect(room.calls).not.toContain('mic:true');
    expect(session.getState().error).toBeNull();
  });

  it('allows the microphone again without turning it on by itself', async () => {
    const { room, session } = setup();
    await session.join(params);
    room.media = { ...room.media, micAllowed: false };
    room.emitChange();
    room.calls.length = 0;
    room.media = { ...room.media, micAllowed: true };
    room.emitChange();
    expect(session.getState().micAllowed).toBe(true);
    expect(session.getState().micEnabled).toBe(false);
    expect(room.calls).not.toContain('mic:true');
    await session.toggleMicrophone();
    expect(room.calls).toContain('mic:true');
  });
});
