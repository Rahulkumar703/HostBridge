// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { roomCodeSchema, type HostBridgeApi } from '@hostbridge/shared';
import App from './App';
import type { CallSessionApi } from './realtime/callSession';
import type { AttachableTrack, CallState, ParticipantView } from './realtime/types';

const IDLE: CallState = {
  status: 'idle',
  micEnabled: false,
  cameraEnabled: false,
  participants: [],
  error: null,
};

class FakeSession implements CallSessionApi {
  state: CallState = IDLE;
  private listeners = new Set<() => void>();
  join = vi.fn(async () => undefined);
  leave = vi.fn(async () => undefined);
  toggleMicrophone = vi.fn(async () => undefined);
  toggleCamera = vi.fn(async () => undefined);
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getState = () => this.state;
  set(partial: Partial<CallState>) {
    act(() => {
      this.state = { ...this.state, ...partial };
      for (const listener of [...this.listeners]) listener();
    });
  }
}

function setBridge(overrides: Partial<HostBridgeApi> = {}): void {
  const api: HostBridgeApi = {
    getAppInfo: async () => ({
      name: 'HostBridge',
      version: '1.2.3',
      platform: 'win32',
      contentProtection: true,
    }),
    getConfig: async () => ({ apiUrl: 'http://127.0.0.1:8787', livekitUrl: 'ws://127.0.0.1:7880' }),
    ...overrides,
  };
  Object.defineProperty(window, 'hostbridge', { value: api, configurable: true });
}

const person = (
  id: string,
  isLocal = false,
  extra: Partial<ParticipantView> = {},
): ParticipantView => ({
  id,
  name: id,
  isLocal,
  videoTrack: null,
  audioTrack: null,
  ...extra,
});

const nameInput = () => screen.getByLabelText('Your name') as HTMLInputElement;
const codeInput = () => screen.getByLabelText('Room code') as HTMLInputElement;
const joinButton = () => screen.getByRole('button', { name: /^Join/ }) as HTMLButtonElement;

let session: FakeSession;
beforeEach(() => {
  session = new FakeSession();
  setBridge();
});
afterEach(() => {
  cleanup();
});

describe('App shell', () => {
  it('shows the name, app information and the capture exclusion state', async () => {
    render(<App session={session} />);
    expect(screen.getByRole('heading', { name: 'HostBridge' })).toBeTruthy();
    expect(await screen.findByText('1.2.3')).toBeTruthy();
    expect(screen.getByText('win32')).toBeTruthy();
    expect(screen.getByText('On')).toBeTruthy();
  });

  it('shows a clear message when app information cannot be read', async () => {
    setBridge({
      getAppInfo: async () => {
        throw new Error('boom');
      },
    });
    render(<App session={session} />);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('leaves the call when the window is closed or reloaded', () => {
    render(<App session={session} />);
    window.dispatchEvent(new Event('beforeunload'));
    expect(session.leave).toHaveBeenCalled();
  });
});

describe('join form', () => {
  it('keeps Join disabled until the name and a valid code are given', async () => {
    render(<App session={session} />);
    await screen.findByText('1.2.3');
    expect(joinButton().disabled).toBe(true);
    fireEvent.change(nameInput(), { target: { value: 'Rahul' } });
    expect(joinButton().disabled).toBe(true);
    fireEvent.change(codeInput(), { target: { value: 'abc' } });
    expect(joinButton().disabled).toBe(true);
    fireEvent.change(codeInput(), { target: { value: 'abcde-fghjk' } });
    await waitFor(() => expect(joinButton().disabled).toBe(false));
  });

  it('explains a code that is not valid, after the field loses focus', () => {
    render(<App session={session} />);
    fireEvent.change(codeInput(), { target: { value: '0123' } });
    fireEvent.blur(codeInput());
    expect(screen.getByText(/10 letters and numbers/)).toBeTruthy();
  });

  it('creates a valid room code with New room', () => {
    render(<App session={session} />);
    fireEvent.click(screen.getByRole('button', { name: 'New room' }));
    expect(roomCodeSchema.safeParse(codeInput().value).success).toBe(true);
  });

  it('joins with the API address, a normalized code and a trimmed name', async () => {
    render(<App session={session} />);
    await screen.findByText('1.2.3');
    fireEvent.change(nameInput(), { target: { value: '  Rahul  ' } });
    fireEvent.change(codeInput(), { target: { value: 'abcde fghjk' } });
    await waitFor(() => expect(joinButton().disabled).toBe(false));
    fireEvent.click(joinButton());
    expect(session.join).toHaveBeenCalledWith({
      apiUrl: 'http://127.0.0.1:8787',
      livekitUrl: 'ws://127.0.0.1:7880',
      code: 'ABCDEFGHJK',
      displayName: 'Rahul',
    });
  });

  it('cannot join when the configuration could not be read', async () => {
    setBridge({
      getConfig: async () => {
        throw new Error('no config');
      },
    });
    render(<App session={session} />);
    fireEvent.change(nameInput(), { target: { value: 'Rahul' } });
    fireEvent.change(codeInput(), { target: { value: 'ABCDEFGHJK' } });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(joinButton().disabled).toBe(true);
  });

  it('shows Connecting and disables the button while joining', () => {
    render(<App session={session} />);
    session.set({ status: 'connecting' });
    expect(screen.getByRole('status').textContent).toContain('Connecting');
    expect(joinButton().disabled).toBe(true);
  });

  it('shows a plain-language error and keeps the form after a failure', () => {
    render(<App session={session} />);
    session.set({ status: 'failed', error: { kind: 'token_unreachable' } });
    expect(screen.getByRole('alert').textContent).toContain(
      'Could not reach the HostBridge service',
    );
    expect(nameInput()).toBeTruthy();
  });
});

describe('call screen', () => {
  const inCall = (extra: Partial<CallState> = {}): Partial<CallState> => ({
    status: 'connected',
    micEnabled: true,
    cameraEnabled: true,
    participants: [person('Rahul', true), person('Sam')],
    ...extra,
  });

  it('shows everyone, what is being sent, and a way to stop each', () => {
    render(<App session={session} />);
    session.set(inCall());
    expect(screen.getByLabelText('Video of Rahul (you)')).toBeTruthy();
    expect(screen.getByLabelText('Video of Sam')).toBeTruthy();
    expect(screen.getByLabelText('What you are sharing').textContent).toContain(
      'Microphone: sending',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Turn microphone off' }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn camera off' }));
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    expect(session.toggleMicrophone).toHaveBeenCalledTimes(1);
    expect(session.toggleCamera).toHaveBeenCalledTimes(1);
    expect(session.leave).toHaveBeenCalledTimes(1);
  });

  it('shows the off state clearly', () => {
    render(<App session={session} />);
    session.set(inCall({ micEnabled: false, cameraEnabled: false }));
    expect(screen.getByLabelText('What you are sharing').textContent).toContain('Microphone: off');
    expect(screen.getByRole('button', { name: 'Turn microphone on' })).toBeTruthy();
  });

  it('tells you when it is waiting for others, and when it is reconnecting', () => {
    render(<App session={session} />);
    session.set(inCall({ participants: [person('Rahul', true)] }));
    expect(screen.getByText(/Waiting for others/)).toBeTruthy();
    session.set({ status: 'reconnecting' });
    expect(screen.getByRole('status').textContent).toContain('Reconnecting');
  });

  it('explains a microphone taken by another app', () => {
    render(<App session={session} />);
    session.set(inCall({ error: { kind: 'device_in_use', device: 'microphone' } }));
    const message = screen.getByRole('alert').textContent ?? '';
    expect(message).toContain('another app');
    expect(message).toContain('exclusive');
  });

  it('explains a device that stopped working during the call', () => {
    render(<App session={session} />);
    session.set(
      inCall({ micEnabled: false, error: { kind: 'device_lost', device: 'microphone' } }),
    );
    const message = screen.getByRole('alert').textContent ?? '';
    expect(message).toContain('microphone stopped working');
    expect(screen.getByRole('button', { name: 'Turn microphone on' })).toBeTruthy();
  });

  it('marks your own tile with a separate (you) element, so a name cannot fake it', () => {
    render(<App session={session} />);
    session.set(inCall({ participants: [person('Rahul', true), person('Sam (you)')] }));
    const own = screen.getByLabelText('Video of Rahul (you)');
    expect(own.querySelector('figcaption span')?.textContent).toBe('(you)');
    // Someone else who calls themselves "Sam (you)" gets no (you) element.
    const other = screen.getByLabelText('Video of Sam (you)');
    expect(other.querySelector('figcaption span')).toBeNull();
  });

  it('shows the lost connection and returns to the join form', () => {
    render(<App session={session} />);
    session.set({ status: 'disconnected', error: { kind: 'connection_lost' } });
    expect(screen.getByRole('alert').textContent).toContain('connection to the call was lost');
    expect(nameInput()).toBeTruthy();
  });

  it('attaches video and audio tracks to elements and detaches them when they go away', () => {
    const video: AttachableTrack = { attach: vi.fn(), detach: vi.fn() };
    const audio: AttachableTrack = { attach: vi.fn(), detach: vi.fn() };
    render(<App session={session} />);
    session.set(
      inCall({
        participants: [
          person('Rahul', true),
          person('Sam', false, { videoTrack: video, audioTrack: audio }),
        ],
      }),
    );
    expect(video.attach).toHaveBeenCalledWith(expect.any(HTMLVideoElement));
    expect(audio.attach).toHaveBeenCalledWith(expect.any(HTMLAudioElement));

    session.set({ status: 'idle', participants: [] });
    expect(video.detach).toHaveBeenCalledTimes(1);
    expect(audio.detach).toHaveBeenCalledTimes(1);
  });

  it('never plays your own audio back', () => {
    const own: AttachableTrack = { attach: vi.fn(), detach: vi.fn() };
    render(<App session={session} />);
    session.set(inCall({ participants: [person('Rahul', true, { audioTrack: own })] }));
    expect(own.attach).not.toHaveBeenCalled();
  });
});
