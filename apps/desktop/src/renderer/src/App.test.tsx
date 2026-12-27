// @vitest-environment jsdom
import { act, cleanup, within, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { writeMessage } from './components/messageInputTesting';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSED_BROWSER_STATE,
  DEFAULT_BROWSER_PREFS,
  DEFAULT_FLOAT_PREFS,
  DEFAULT_KEYMAP,
  DEFAULT_KEY_ENABLED,
  type HostBridgeApi,
} from '@hostbridge/shared';
import type { SubtitleStatus } from './subtitles/types';
import App from './App';
import { ApiError } from './api/apiClient';
import type { RoomsApi } from './api/roomsClient';
import { DmStore } from './messaging/dmStore';
import { CONV, conv, fakeApi, msg } from './messaging/fixtures';
import type { AuthSessionApi, AuthState } from './auth/authSession';
import type { CallSessionApi } from './realtime/callSession';
import type {
  AttachableTrack,
  CallChat,
  CallState,
  ChatSnapshot,
  ParticipantView,
} from './realtime/types';

vi.mock('./realtime/appSounds', () => ({
  playRinging: vi.fn(),
  playCalling: vi.fn(),
  playCallWaiting: vi.fn(),
  RING_INTERVAL_MS: 3000,
  playReconnecting: vi.fn(),
  playPeerLost: vi.fn(),
  playReconnected: vi.fn(),
  RECONNECT_TONE_INTERVAL_MS: 2500,
}));
import * as tone from './realtime/appSounds';

const IDLE: CallState = {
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

class FakeChat implements CallChat {
  snapshot: ChatSnapshot = {
    items: [],
    unread: 0,
    meetingStartedAt: null,
    chatClosed: false,
    ownerIdentity: null,
    subtitlesOn: [],
  };
  private listeners = new Set<() => void>();
  send = vi.fn(async (text: string) => void text);
  setOpen = vi.fn();
  setSubtitlesOn = vi.fn();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.snapshot;
  set(partial: Partial<ChatSnapshot>) {
    act(() => {
      this.snapshot = { ...this.snapshot, ...partial };
      for (const listener of [...this.listeners]) listener();
    });
  }
}

class FakeSession implements CallSessionApi {
  state: CallState = IDLE;
  chat = new FakeChat();
  private listeners = new Set<() => void>();
  join = vi.fn(async () => undefined);
  leave = vi.fn(async () => undefined);
  toggleMicrophone = vi.fn(async () => undefined);
  toggleCamera = vi.fn(async () => undefined);
  startShare = vi.fn(async () => undefined);
  stopShare = vi.fn(async () => undefined);
  watchShare = vi.fn();
  unwatchShare = vi.fn();
  listDevices = vi.fn(async () => ({ audioInputs: [], audioOutputs: [], videoInputs: [] }));
  setDevice = vi.fn(async () => undefined);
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

const SIGNED_OUT: AuthState = { status: 'signedOut', user: null, busy: false, error: null };
const SIGNED_IN: AuthState = {
  status: 'signedIn',
  user: { id: '11111111-1111-4111-8111-111111111111', email: 'o@example.com', displayName: 'Olly' },
  busy: false,
  error: null,
};

class FakeAuth implements AuthSessionApi {
  state: AuthState = SIGNED_OUT;
  private listeners = new Set<() => void>();
  restore = vi.fn(async () => undefined);
  login = vi.fn(async () => undefined);
  register = vi.fn(async () => undefined);
  logout = vi.fn(async () => undefined);
  getAccessToken = vi.fn(async () => 'access-token');
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getState = () => this.state;
  set(state: AuthState) {
    act(() => {
      this.state = state;
      for (const listener of [...this.listeners]) listener();
    });
  }
}

const OTHER = { identity: 'guest:22222222-2222-4222-8222-222222222222', name: 'Gus' };

function fakeRooms(): RoomsApi & { [K in keyof RoomsApi]: ReturnType<typeof vi.fn> } {
  return {
    createRoom: vi.fn(async () => ({ code: 'ABCDEFGHJK', expiresAt: '2030-01-01T00:00:00Z' })),
    listMyRooms: vi.fn(async () => []),
    getRoom: vi.fn(async () => ({ participants: [OTHER], locked: false, chatClosed: false })),
    removeParticipant: vi.fn(async () => undefined),
    endRoom: vi.fn(async () => undefined),
    setRoomLocked: vi.fn(async () => undefined),
    setChatClosed: vi.fn(async () => undefined),
    setMicrophoneAllowed: vi.fn(async () => undefined),
    setCameraAllowed: vi.fn(async () => undefined),
  };
}

let auth: FakeAuth;
let rooms: ReturnType<typeof fakeRooms>;
function renderApp() {
  return render(<App session={session} auth={auth} rooms={rooms} />);
}

function setBridge(overrides: Partial<HostBridgeApi> = {}): void {
  const api: HostBridgeApi = {
    armComputerSound: async () => true,
    history: {
      append: async () => undefined,
      get: async () => [],
      sessions: async () => [],
      summary: async () => ({ count: 0, bytes: 0, oldest: null, newest: null }),
      copy: async () => ({ count: 0 }),
      exportTxt: async () => ({ saved: false, count: 0 }),
      delete: async () => undefined,
      prune: async () => undefined,
      deleteAll: async () => undefined,
      getSubtitlePrefs: async () => ({
        autoCopyLines: false,
        captionPosition: null,
        subtitleOthers: true,
        subtitleOthersScreen: true,
        subtitleMyVoice: true,
        subtitleMySound: false,
        saveHistory: false,
        historyNoticeAccepted: false,
      }),
      setSubtitlePrefs: async (prefs) => prefs,
    },
    subtitles: {
      start: async () => undefined,
      stop: async () => undefined,
      getStatus: async () => ({ state: 'off' as const }),
      onStatus: () => () => undefined,
      pushPcm: () => undefined,
      onText: () => () => undefined,
      onListening: () => () => undefined,
      getCloudState: async () => ({
        engine: 'local' as const,
        encryptionAvailable: true,
        keys: [],
      }),
      setEngine: async () => undefined,
      addKey: async () => undefined,
      renameKey: async () => undefined,
      removeKey: async () => undefined,
      moveKey: async () => undefined,
      recheckKeys: async () => undefined,
      onCloudState: () => () => undefined,
      listModels: async () => ({ selected: 'parakeet-110m' as const, models: [] }),
      selectModel: async () => undefined,
      downloadModel: async () => undefined,
      cancelDownload: async () => undefined,
      removeModel: async () => undefined,
      onModelInfo: () => () => undefined,
    },
    browser: {
      open: vi.fn(async () => ({ ...CLOSED_BROWSER_STATE, open: true })),
      close: vi.fn(async () => undefined),
      setCaptions: vi.fn(async () => undefined),
      onCaptionDrag: () => () => undefined,
      setBounds: vi.fn(async () => undefined),
      navigate: vi.fn(async () => true),
      command: vi.fn(async () => undefined),
      getState: async () => CLOSED_BROWSER_STATE,
      onState: () => () => undefined,
      onShortcut: () => () => undefined,
      getPrefs: async () => DEFAULT_BROWSER_PREFS,
      setPrefs: async (prefs) => ({ ...DEFAULT_BROWSER_PREFS, ...prefs }),
      clearData: async () => undefined,
    },
    floats: {
      getPrefs: vi.fn(async () => DEFAULT_FLOAT_PREFS),
      setPrefs: vi.fn(async (prefs) => ({ ...DEFAULT_FLOAT_PREFS, ...prefs })),
      onPrefs: () => () => undefined,
      setLive: vi.fn(async () => undefined),
      setCaptions: vi.fn(async () => undefined),
    },
    updates: {
      getStatus: async () => ({ state: 'disabled' as const }),
      check: async () => ({ state: 'disabled' as const }),
      download: async () => ({ state: 'disabled' as const }),
      install: async () => undefined,
      onStatus: () => () => undefined,
    },
    log: async () => undefined,
    openLogs: async () => true,
    openExternalLink: async () => undefined,
    getAppInfo: async () => ({
      name: 'HostBridge',
      version: '1.2.3',
      platform: 'win32',
      contentProtection: true,
      opacity: 1,
      clickThrough: false,
    }),
    getAlwaysOnTop: async () => true,
    setAlwaysOnTop: async (on) => on,
    onWindowVisibility: () => () => undefined,
    getConfig: async () => ({ apiUrl: 'http://127.0.0.1:8787', livekitUrl: 'ws://127.0.0.1:7880' }),
    getEnvironmentState: async () => ({
      builtin: {
        env: 'dev' as const,
        apiUrl: 'http://127.0.0.1:8787',
        livekitUrl: 'ws://127.0.0.1:7880',
      },
      servers: [],
      selection: { serverId: 'builtin' },
      active: { serverId: 'builtin' },
      customAllowed: false,
    }),
    setEnvironmentSelection: async () => ({ restartRequired: true as const }),
    checkServerAddress: async () => ({ reachable: true }),
    checkServer: async () => ({ reachable: true }),
    getAlertPrefs: async () => ({
      popup: true,
      notifications: false,
      hiddenCheck: false,
      sounds: false,
    }),
    setAlertPrefs: async (prefs) => prefs,
    addServer: async () => ({ servers: [], selection: { serverId: 'builtin' } }),
    removeServer: async () => ({ servers: [], selection: { serverId: 'builtin' } }),
    restartApp: async () => undefined,
    login: async () => ({ status: 'failed' as const, httpStatus: 0 }),
    register: async () => ({ status: 'failed' as const, httpStatus: 0 }),
    refreshSession: async () => ({ status: 'signed_out' as const }),
    clearRefreshToken: async () => undefined,
    listCaptureSources: async () => [],
    selectCaptureSource: async () => true,
    copyText: async () => undefined,
    copySubtitleText: async () => undefined,
    setContentProtection: async (enabled: boolean) => enabled,
    setOpacity: async (value: number) => value,
    onOpacityChange: () => () => undefined,
    setClickThrough: async (on: boolean) => on,
    onClickThroughChange: () => () => undefined,
    controlWindow: async () => undefined,
    getWindowState: async () => ({ maximized: false, captureHidden: true }),
    onWindowState: () => () => undefined,
    takePendingJoinCode: async () => null,
    onJoinLink: () => () => undefined,
    getKeyEnabled: vi.fn(async () => ({ ...DEFAULT_KEY_ENABLED })),
    setKeyEnabled: vi.fn(async () => ({ ok: true as const, enabled: { ...DEFAULT_KEY_ENABLED } })),
    getKeymap: vi.fn(async () => ({ ...DEFAULT_KEYMAP })),
    setShortcut: vi.fn(async () => ({ ok: true as const, keymap: { ...DEFAULT_KEYMAP } })),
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
  shareAvailable: false,
  shareTrack: null,
  shareAudioTrack: null,
  ...extra,
});

const nameInput = () => screen.getByLabelText('Your name') as HTMLInputElement;
const codeInput = () => screen.getByLabelText('Room code') as HTMLInputElement;
const joinButton = () => screen.getByRole('button', { name: /^Join/ }) as HTMLButtonElement;

let session: FakeSession;
beforeEach(() => {
  session = new FakeSession();
  auth = new FakeAuth();
  rooms = fakeRooms();
  setBridge();
});
afterEach(() => {
  cleanup();
});

/** Lets the fake bridge's promises (config, app info) resolve. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Opens Settings; with a page name also opens that page from its tile. */
async function openSettings(page?: string) {
  const gear = screen.queryByRole('button', { name: /^Settings/ });
  fireEvent.click(gear ?? screen.getByRole('button', { name: /^Signed in as/ }));
  await screen.findByRole('dialog', { name: 'Settings' });
  // The person's own button opens their account, not the tiles.
  if (!gear && page !== 'Your account')
    fireEvent.click(screen.getByRole('button', { name: 'Back to all settings' }));
  if (page && page !== 'Your account')
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${page}`) }));
}

describe('App shell', () => {
  it('shows the name, app information and the capture exclusion state', async () => {
    renderApp();
    expect(screen.getByRole('heading', { name: 'HostBridge' })).toBeTruthy();
    await settle();
    await openSettings('About');
    expect(screen.getByText('1.2.3')).toBeTruthy();
    expect(screen.getByText('Windows')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to all settings' }));
    fireEvent.click(screen.getByRole('button', { name: /^Window & privacy/ }));
    expect(
      screen.getByRole('switch', { name: 'Hide from screen share' }).getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('opens the log folder from Settings > About', async () => {
    const openLogs = vi.fn(async () => true);
    setBridge({ openLogs });
    renderApp();
    await settle();
    await openSettings('About');
    fireEvent.click(screen.getByRole('button', { name: 'Open logs folder' }));
    expect(openLogs).toHaveBeenCalledTimes(1);
  });

  it('fills in the room code from a link that started the app, without joining', async () => {
    setBridge({ takePendingJoinCode: async () => 'ABCDEFGH23' });
    renderApp();
    await settle();
    expect(codeInput().value).toBe('ABC-DEFG-H23'); // shown in groups, like Meet
    expect(session.join).not.toHaveBeenCalled();
  });

  it('fills in the room code from a link opened while the app runs, without joining', async () => {
    let deliver: (code: string) => void = () => undefined;
    setBridge({
      onJoinLink: (listener) => {
        deliver = listener;
        return () => undefined;
      },
    });
    renderApp();
    await settle();
    act(() => deliver('KMNPQRST23'));
    expect(codeInput().value).toBe('KMN-PQRS-T23');
    expect(session.join).not.toHaveBeenCalled();
  });

  it('turns click-through on from Settings: the bridge is asked, Settings closes and the title bar says so', async () => {
    let listener: (on: boolean) => void = () => undefined;
    const setClickThrough = vi.fn(async (on: boolean) => on);
    setBridge({
      setClickThrough,
      onClickThroughChange: (l) => {
        listener = l;
        return () => undefined;
      },
    });
    renderApp();
    await settle();
    await openSettings('Window');
    const toggle = screen.getByRole('switch', { name: 'Click through the window' });
    expect(toggle.getAttribute('aria-checked')).toBe('false'); // off by default
    expect(screen.getByText(/Turn it off with Ctrl \+ Alt \+ T/)).toBeTruthy();

    fireEvent.click(toggle);
    await settle();
    expect(setClickThrough).toHaveBeenCalledWith(true);
    expect(screen.queryByRole('dialog')).toBeNull(); // the window ignores the mouse now
    expect(screen.getByText(/Clicks pass through/)).toBeTruthy();

    act(() => listener(false)); // the key (or a second start) turned it off
    expect(screen.queryByText(/Clicks pass through/)).toBeNull();
  });

  it('has an Always on top switch that is on by default and changes the window', async () => {
    const setAlwaysOnTop = vi.fn(async (on: boolean) => on);
    setBridge({ setAlwaysOnTop });
    renderApp();
    await settle();
    await openSettings('Window');
    const toggle = await screen.findByRole('switch', { name: 'Always on top' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Keeps HostBridge above other windows.')).toBeTruthy();
    fireEvent.click(toggle);
    await settle();
    expect(setAlwaysOnTop).toHaveBeenCalledWith(false);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
  });

  it('closes Settings with a click outside the card, not with a click inside it', async () => {
    renderApp();
    await settle();
    await openSettings('Window');
    const dialog = screen.getByRole('dialog', { name: 'Settings' });
    fireEvent.mouseDown(screen.getByTestId('settings-page'));
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBe(dialog);
    // The dimmed backdrop is the card's parent (dialog > glass panel > backdrop).
    fireEvent.mouseDown(dialog.parentElement!.parentElement!);
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
  });

  it('keeps the Settings title and close button pinned while the page scrolls', async () => {
    renderApp();
    await settle();
    await openSettings('Window');
    const header = screen.getByRole('heading', { name: 'Window & privacy' }).parentElement;
    // The header, with Back and Close in it, sits above the part that scrolls.
    expect(header?.className).toContain('shrink-0');
    expect(header?.className).not.toContain('overflow');
    expect(header?.nextElementSibling).toBe(screen.getByTestId('settings-page'));
    expect(header?.nextElementSibling?.className).toContain('overflow-y-auto');
    expect(header?.contains(screen.getByRole('button', { name: 'Close' }))).toBe(true);
    expect(header?.contains(screen.getByRole('button', { name: 'Back to all settings' }))).toBe(
      true,
    );
  });

  it('says why when click-through is refused', async () => {
    setBridge({ setClickThrough: async () => false });
    renderApp();
    await settle();
    await openSettings('Window');
    fireEvent.click(screen.getByRole('switch', { name: 'Click through the window' }));
    await settle();
    expect(screen.getByRole('alert').textContent).toContain('Could not turn on click through');
    expect(screen.getByRole('dialog')).toBeTruthy(); // Settings stays open
    expect(screen.queryByText(/Clicks pass through/)).toBeNull();
  });

  it('sets the window transparency with the slider and shows the value applied', async () => {
    const setOpacity = vi.fn(async (value: number) => value);
    setBridge({ setOpacity });
    renderApp();
    await settle();
    await openSettings('Window');
    const slider = screen.getByLabelText('See through the window') as HTMLInputElement;
    expect(slider.min).toBe('30'); // the window can never be made invisible
    expect(slider.value).toBe('100');
    fireEvent.change(slider, { target: { value: '60' } });
    await settle();
    expect(setOpacity).toHaveBeenCalledWith(0.6);
    expect((screen.getByLabelText('See through the window') as HTMLInputElement).value).toBe('60');
    expect(screen.getByText('60% solid')).toBeTruthy();
  });

  it('shows a clear message when app information cannot be read', async () => {
    setBridge({
      getAppInfo: async () => {
        throw new Error('boom');
      },
    });
    renderApp();
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('leaves the call when the window is closed or reloaded', () => {
    renderApp();
    window.dispatchEvent(new Event('beforeunload'));
    expect(session.leave).toHaveBeenCalled();
  });
});

describe('join form', () => {
  it('shows the code in groups as it is typed, and sends the plain code to the call', async () => {
    renderApp();
    await settle();
    fireEvent.change(nameInput(), { target: { value: 'Rahul' } });
    fireEvent.change(codeInput(), { target: { value: 'abcdefgh23' } });
    expect(codeInput().value).toBe('ABC-DEFG-H23');
    fireEvent.click(joinButton());
    await waitFor(() => expect(session.join).toHaveBeenCalledOnce());
    expect(JSON.stringify(session.join.mock.calls[0])).toContain('"ABCDEFGH23"'); // no hyphens
    expect(JSON.stringify(session.join.mock.calls[0])).not.toContain('-');
  });

  it('takes a pasted code with hyphens or spaces', async () => {
    renderApp();
    await settle();
    fireEvent.change(nameInput(), { target: { value: 'Rahul' } });
    fireEvent.change(codeInput(), { target: { value: ' abc-defg h23 ' } });
    expect(codeInput().value).toBe('ABC-DEFG-H23');
    expect(joinButton().disabled).toBe(false);
  });

  it('keeps Join disabled until the name and a valid code are given', async () => {
    renderApp();
    await settle();
    expect(joinButton().disabled).toBe(true);
    fireEvent.change(nameInput(), { target: { value: 'Rahul' } });
    expect(joinButton().disabled).toBe(true);
    fireEvent.change(codeInput(), { target: { value: 'abc' } });
    expect(joinButton().disabled).toBe(true);
    fireEvent.change(codeInput(), { target: { value: 'abcde-fghjk' } });
    await waitFor(() => expect(joinButton().disabled).toBe(false));
  });

  it('explains a code that is not valid, after the field loses focus', () => {
    renderApp();
    fireEvent.change(codeInput(), { target: { value: '0123' } });
    fireEvent.blur(codeInput());
    expect(screen.getByText(/10 letters and numbers/)).toBeTruthy();
  });

  it('joins with the API address, a normalized code and a trimmed name', async () => {
    renderApp();
    await settle();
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
    renderApp();
    fireEvent.change(nameInput(), { target: { value: 'Rahul' } });
    fireEvent.change(codeInput(), { target: { value: 'ABCDEFGHJK' } });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(joinButton().disabled).toBe(true);
  });

  it('shows Connecting and disables the button while joining', () => {
    renderApp();
    session.set({ status: 'connecting' });
    expect(screen.getByRole('status').textContent).toContain('Connecting');
    expect(joinButton().disabled).toBe(true);
  });

  it('shows a plain-language error and keeps the form after a failure', () => {
    renderApp();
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

  it('blurs the call with "Connecting…" and beeps while this PC is reconnecting, and chimes when back', () => {
    renderApp();
    session.set(inCall());
    expect(screen.queryByText('Connecting…')).toBeNull();
    session.set({ status: 'reconnecting' });
    expect(screen.getByText('Connecting…')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Connection lost. Reconnecting…');
    expect(tone.playReconnecting).toHaveBeenCalled();
    session.set({ status: 'connected' });
    expect(screen.queryByText('Connecting…')).toBeNull();
    expect(tone.playReconnected).toHaveBeenCalledTimes(1);
  });

  it('does not chime when a reconnect ends in leaving the call', () => {
    vi.mocked(tone.playReconnected).mockClear();
    renderApp();
    session.set(inCall());
    session.set({ status: 'reconnecting' });
    session.set({ status: 'disconnected', participants: [] });
    expect(tone.playReconnected).not.toHaveBeenCalled();
  });

  it('shows another person as reconnecting (blurred) while their connection is lost', () => {
    vi.mocked(tone.playPeerLost).mockClear();
    renderApp();
    session.set(inCall());
    expect(screen.queryByText('Reconnecting…')).toBeNull();
    session.set({
      participants: [person('Rahul', true), person('Sam', false, { connectionLost: true })],
    });
    const tile = screen.getByLabelText('Video of Sam');
    expect(within(tile).getByText('Reconnecting…')).toBeTruthy();
    expect(tone.playPeerLost).toHaveBeenCalledTimes(1);
    session.set({ participants: [person('Rahul', true), person('Sam')] });
    expect(screen.queryByText('Reconnecting…')).toBeNull();
  });

  it('shows everyone, what is being sent, and a way to stop each', () => {
    renderApp();
    session.set(inCall());
    expect(screen.getByLabelText('Your video, Rahul')).toBeTruthy();
    expect(screen.getByLabelText('Video of Sam')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Turn microphone off' }).getAttribute('aria-pressed'),
    ).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Turn microphone off' }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn camera off' }));
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    expect(session.toggleMicrophone).toHaveBeenCalledTimes(1);
    expect(session.toggleCamera).toHaveBeenCalledTimes(1);
    expect(session.leave).toHaveBeenCalledTimes(1);
  });

  it('hides the name labels while the view is locked and shows them again when unlocked', () => {
    renderApp();
    session.set(inCall());
    expect(screen.getByText('Sam')).toBeTruthy();
    expect(screen.getByText('(you)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
    expect(screen.queryByText('Sam')).toBeNull();
    expect(screen.queryByText('(you)')).toBeNull();
    expect(screen.getByLabelText('Video of Sam')).toBeTruthy(); // still named for screen readers

    fireEvent.click(screen.getByRole('button', { name: 'Unlock view' }));
    expect(screen.getByText('Sam')).toBeTruthy();
  });

  it('lock leaves only the tiles and an unlock button; unlocking restores everything', () => {
    renderApp();
    session.set(inCall());
    fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
    expect(screen.getByTestId('control-bar').hidden).toBe(true);
    expect(screen.queryByRole('button', { name: 'Leave' })).toBeNull();
    expect(document.querySelector('header')!.hidden).toBe(true);
    expect(screen.queryByRole('button', { name: /^(Pin|Unpin) / })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Full window' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: /^Show participants|^Hide participants/ }),
    ).toBeNull();
    expect(screen.getByLabelText('Video of Sam')).toBeTruthy();
    expect(screen.getByLabelText('Your video, Rahul')).toBeTruthy();
    // The live mic indicator stays; the unlock button is reachable.
    expect(screen.getByTestId('locked-pill')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Unlock view' }));
    expect(screen.getByTestId('control-bar').hidden).toBe(false);
    expect(screen.getByRole('button', { name: 'Leave' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pin Sam' })).toBeTruthy();
    expect(screen.queryByTestId('locked-pill')).toBeNull();
  });

  it('Escape unlocks the view', () => {
    renderApp();
    session.set(inCall());
    fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Lock view' })).toBeTruthy();
  });

  it('keeps the controls while a tile fills the window, and offers the lock in the title bar', () => {
    renderApp();
    session.set(inCall());
    fireEvent.click(screen.getAllByRole('button', { name: 'Full window' })[0]!);
    // Full window only covers the rest: the call buttons and the tile's own still come on hover.
    expect(screen.getByTestId('control-bar').hidden).toBe(false);
    expect(screen.getByTestId('control-bar').className).toContain('fixed');
    expect(screen.getByRole('button', { name: 'Leave' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Lock view' })).toHaveLength(1);
    // The status pill stays for the live mic, without an Unlock button.
    expect(screen.getByTestId('locked-pill')).toBeTruthy();
    expect(screen.getByLabelText('Microphone is on')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Unlock view' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Exit full window' }));
    expect(screen.getByTestId('control-bar').hidden).toBe(false);
    expect(screen.queryByTestId('locked-pill')).toBeNull();
  });

  it('shares through the picker, and watches a share only after Watch', async () => {
    setBridge({
      listCaptureSources: async () => [
        {
          id: 'screen:1:0',
          name: 'Entire screen',
          kind: 'screen',
          thumbnail: 'data:image/png;base64,AA',
        },
      ],
    });
    renderApp();
    session.set(
      inCall({ participants: [person('Rahul', true), { ...person('Sam'), shareAvailable: true }] }),
    );
    fireEvent.click(screen.getByRole('button', { name: "Watch Sam's screen" }));
    expect(session.watchShare).toHaveBeenCalledWith(person('Sam').id);

    fireEvent.click(screen.getByRole('button', { name: 'Share screen' }));
    fireEvent.click(await screen.findByRole('button', { name: /Entire screen/ }));
    await waitFor(() => expect(session.startShare).toHaveBeenCalledTimes(1));
    // Computer sound is shared unless the person switched it off.
    expect(session.startShare).toHaveBeenCalledWith(true);

    session.set({ sharing: true });
    expect(screen.getByText('Everyone can see your screen now')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Stop sharing' })[0]!);
    expect(session.stopShare).toHaveBeenCalledTimes(1);
  });

  it('lists screens and app windows on separate tabs in the share picker', async () => {
    const selectCaptureSource = vi.fn(async () => true);
    const thumbnail = 'data:image/png;base64,AA';
    setBridge({
      selectCaptureSource,
      listCaptureSources: async () => [
        { id: 'screen:1:0', name: 'Screen 1', kind: 'screen', thumbnail },
        { id: 'screen:2:0', name: 'Screen 2', kind: 'screen', thumbnail },
        { id: 'window:7:0', name: 'Notes', kind: 'window', thumbnail },
      ],
    });
    renderApp();
    session.set(inCall());
    fireEvent.click(screen.getByRole('button', { name: 'Share screen' }));

    // Entire screen is the first tab and is open by default.
    expect(await screen.findByRole('tab', { name: 'Entire screen' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Entire screen' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByRole('button', { name: /Screen 1/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Screen 2/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Notes/ })).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'App windows' }));
    expect(screen.getByRole('tab', { name: 'App windows' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.queryByRole('button', { name: /Screen 1/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Notes/ }));
    await waitFor(() => expect(selectCaptureSource).toHaveBeenCalledWith('window:7:0'));
  });

  it('shares without computer sound when the person switches the sound off in the picker', async () => {
    setBridge({
      selectCaptureSource: async () => true,
      listCaptureSources: async () => [
        {
          id: 'screen:1:0',
          name: 'Screen 1',
          kind: 'screen',
          thumbnail: 'data:image/png;base64,AA',
        },
      ],
    });
    renderApp();
    session.set(inCall());
    fireEvent.click(screen.getByRole('button', { name: 'Share screen' }));

    const sound = await screen.findByRole('switch', { name: 'Share computer sound' });
    expect(sound.getAttribute('aria-checked')).toBe('true'); // on by default
    fireEvent.click(sound);
    fireEvent.click(await screen.findByRole('button', { name: /Screen 1/ }));
    await waitFor(() => expect(session.startShare).toHaveBeenCalledWith(false));
  });

  it('lists windows again when Refresh is pressed in the share picker', async () => {
    let windows = 0;
    const thumbnail = 'data:image/png;base64,AA';
    const listCaptureSources = vi.fn(async () => [
      { id: 'screen:1:0', name: 'Screen 1', kind: 'screen' as const, thumbnail },
      ...Array.from({ length: windows }, (_, i) => ({
        id: `window:${i}:0`,
        name: `Notes ${i}`,
        kind: 'window' as const,
        thumbnail,
      })),
    ]);
    setBridge({ listCaptureSources });
    renderApp();
    session.set(inCall());
    fireEvent.click(screen.getByRole('button', { name: 'Share screen' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'App windows' }));
    expect(screen.getByText(/No app windows were found/)).toBeTruthy();

    windows = 2; // a window was restored or opened meanwhile
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByRole('button', { name: /Notes 1/ })).toBeTruthy();
    expect(listCaptureSources).toHaveBeenCalledTimes(2);
  });

  it('looks again for window previews a few times, then explains why they are missing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const blank = 'data:image/png;base64,AA'; // too short to be a real preview
      const listCaptureSources = vi.fn(async () => [
        {
          id: 'screen:1:0',
          name: 'Screen 1',
          kind: 'screen' as const,
          thumbnail: 'data:image/png;base64,' + 'A'.repeat(300),
        },
        { id: 'window:7:0', name: 'Notes', kind: 'window' as const, thumbnail: blank },
      ]);
      setBridge({ listCaptureSources });
      renderApp();
      session.set(inCall());
      fireEvent.click(screen.getByRole('button', { name: 'Share screen' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      fireEvent.click(screen.getByRole('tab', { name: 'App windows' }));
      expect(screen.queryByText(/Window previews are not available/)).toBeNull(); // still trying

      for (let i = 0; i < 4; i++) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(2100);
        });
      }
      expect(listCaptureSources).toHaveBeenCalledTimes(4); // the first look and three more
      expect(screen.getByText(/Window previews are not available/)).toBeTruthy();
      expect(screen.getByRole('button', { name: /Notes/ })).toBeTruthy(); // still pickable by name
    } finally {
      vi.useRealTimers();
    }
  });

  it('says so when a share picker tab has nothing in it', async () => {
    setBridge({
      listCaptureSources: async () => [
        {
          id: 'screen:1:0',
          name: 'Screen 1',
          kind: 'screen',
          thumbnail: 'data:image/png;base64,AA',
        },
      ],
    });
    renderApp();
    session.set(inCall());
    fireEvent.click(screen.getByRole('button', { name: 'Share screen' }));
    await screen.findByRole('tab', { name: 'App windows' });
    fireEvent.click(screen.getByRole('tab', { name: 'App windows' }));
    expect(screen.getByText(/No app windows were found/)).toBeTruthy();
  });

  it('pins anyone from their tile, even with just two people, and unpins again', () => {
    renderApp();
    session.set(inCall());
    expect(screen.queryByLabelText('Pinned person')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Pin Sam' }));
    const stage = screen.getByLabelText('Pinned person');
    expect(stage.querySelector('figure[aria-label="Video of Sam"]')).toBeTruthy();
    // Everyone else goes to the side strip (you), and the pinned person is not repeated there.
    const strip = screen.getByLabelText('Participants');
    expect(strip.querySelector('figure[aria-label="Your video, Rahul"]')).toBeTruthy();
    expect(strip.querySelector('figure[aria-label="Video of Sam"]')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Unpin Sam' }));
    expect(screen.queryByLabelText('Pinned person')).toBeNull();
    expect(screen.getByLabelText('Video of Sam')).toBeTruthy();
  });

  it('can pin yourself, and a pinned person who leaves is unpinned', () => {
    renderApp();
    session.set(inCall());
    fireEvent.click(screen.getByRole('button', { name: 'Pin Rahul' }));
    expect(
      screen
        .getByLabelText('Pinned person')
        .querySelector('figure[aria-label="Your video, Rahul"]'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Unpin Rahul' }));

    fireEvent.click(screen.getByRole('button', { name: 'Pin Sam' }));
    expect(screen.getByLabelText('Pinned person')).toBeTruthy();
    act(() => session.set({ participants: [person('Rahul', true)] }));
    expect(screen.queryByLabelText('Pinned person')).toBeNull();
  });

  it('shows the participants icon with more than one person, and opens the same sidebar to pin from', () => {
    renderApp();
    session.set(inCall({ participants: [person('Rahul', true)] }));
    expect(screen.queryByRole('button', { name: /participants/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Pin / })).toBeNull(); // nobody to compare with

    act(() => session.set({ participants: [person('Rahul', true), person('Sam'), person('Mia')] }));
    expect(screen.queryByLabelText('Participants')).toBeNull(); // closed until asked for
    fireEvent.click(screen.getByRole('button', { name: 'Show participants (3)' }));

    // The same sidebar as in the pinned layout: small video tiles of everyone, each with Pin.
    const sidebar = screen.getByLabelText('Participants');
    for (const label of ['Your video, Rahul', 'Video of Sam', 'Video of Mia']) {
      expect(sidebar.querySelector(`figure[aria-label="${label}"]`)).toBeTruthy();
    }
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Pin Mia' }));

    const stage = screen.getByLabelText('Pinned person');
    expect(stage.querySelector('figure[aria-label="Video of Mia"]')).toBeTruthy();
    const strip = screen.getByLabelText('Participants'); // still open, now without Mia
    expect(strip.querySelector('figure[aria-label="Video of Mia"]')).toBeNull();
    expect(strip.querySelector('figure[aria-label="Video of Sam"]')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Hide participants' }));
    expect(screen.queryByLabelText('Participants')).toBeNull();
  });

  it('switches the sidebar with the header icons, which show which view is on', () => {
    renderApp();
    session.set(inCall());
    const chatIcon = () => screen.getByRole('button', { name: 'Chat' });
    const peopleIcon = () => screen.getByRole('button', { name: /^(Show|Hide) participants/ });
    expect(chatIcon().getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(chatIcon());
    expect(chatIcon().getAttribute('aria-pressed')).toBe('true');
    expect(peopleIcon().getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('tablist')).toBeNull(); // the icons are the switch
    expect(screen.getByRole('log', { name: 'Chat messages' })).toBeTruthy();
    expect(session.chat.setOpen).toHaveBeenLastCalledWith(true);
    expect(document.activeElement).toBe(screen.getByLabelText('Message everyone'));
    const chatSide = screen.getByRole('complementary', { name: 'Chat' });
    expect(chatSide.querySelector('figure')).toBeNull(); // no tiles behind chat
    // The room code is the first row of the chat view (and nowhere else while the sidebar is open).
    expect(within(chatSide).getByRole('button', { name: 'Copy invite link' })).toBeTruthy();

    fireEvent.click(peopleIcon());
    expect(peopleIcon().getAttribute('aria-pressed')).toBe('true');
    const people = screen.getByRole('complementary', { name: 'Participants' });
    expect(people.querySelector('figure')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copy invite link' })).toBeNull(); // chat only
    expect(session.chat.setOpen).toHaveBeenLastCalledWith(false);

    fireEvent.click(chatIcon());
    fireEvent.click(chatIcon()); // showing: closes
    expect(screen.queryByRole('complementary')).toBeNull();
    // Closed: the floating pill is back.
    expect(screen.getByRole('button', { name: 'Copy invite link' })).toBeTruthy();
  });

  it('shows the unread count on the chat icon, 9+ at most', () => {
    renderApp();
    session.set(inCall());
    session.chat.set({ unread: 1 });
    expect(screen.getByRole('button', { name: 'Chat, 1 unread' })).toBeTruthy();
    session.chat.set({ unread: 25 });
    const button = screen.getByRole('button', { name: 'Chat, 25 unread' });
    expect(button.textContent).toBe('9+');
  });

  it('sends on Enter, not on Shift+Enter, and shows items as plain text', () => {
    renderApp();
    session.set(inCall());
    session.chat.set({
      meetingStartedAt: 1,
      items: [
        {
          id: '1',
          kind: 'message',
          senderId: 'g',
          senderName: 'Gus',
          isLocal: false,
          text: '<b>hi</b> https://x.test',
          at: Date.UTC(2026, 0, 1, 6, 40),
        },
        { id: '0', kind: 'started', name: 'Olly', at: Date.UTC(2026, 0, 1, 6, 53) },
        { id: '2', kind: 'joined', name: 'Gus', at: Date.UTC(2026, 0, 1, 9, 42) },
        { id: '4', kind: 'left', name: 'Gus', at: Date.UTC(2026, 0, 1, 9, 45) },
        {
          id: '3',
          kind: 'message',
          senderId: 'r',
          senderName: 'R',
          isLocal: true,
          text: 'yo',
          at: Date.UTC(2026, 0, 1, 6, 45),
          failed: true,
        },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    const log = screen.getByRole('log');
    expect(within(log).getByText('<b>hi</b> https://x.test')).toBeTruthy();
    expect(log.querySelector('b, a')).toBeNull();
    // Clock times are India time (IST).
    expect(within(log).getByText('Meeting started by Olly at 12:23 PM')).toBeTruthy();
    expect(within(log).getByText('Gus joined the call at 3:12 PM')).toBeTruthy();
    expect(within(log).getByText('Gus left the call at 3:15 PM')).toBeTruthy();
    expect(within(log).getByText('12:10 PM')).toBeTruthy(); // Gus's message, beside his name
    expect(within(log).getByText('Not sent')).toBeTruthy();

    const box = screen.getByLabelText('Message everyone');
    expect(document.activeElement).toBe(box);
    writeMessage(box, 'hello');
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(session.chat.send).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(session.chat.send).toHaveBeenCalledWith('hello');
  });

  it('opens the emoji tab from the clip, inserts an emoji and closes with Escape, returning focus', () => {
    renderApp();
    session.set(inCall());
    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    const toggle = screen.getByRole('button', { name: 'Attach' });
    fireEvent.click(toggle);
    expect(
      within(screen.getByRole('group', { name: 'Emoji' })).getAllByRole('button'),
    ).toHaveLength(28);
    fireEvent.click(screen.getByRole('button', { name: 'thumbs up' }));
    expect(screen.getByLabelText('Message everyone').textContent).toBe('👍');
    fireEvent.keyDown(screen.getByRole('button', { name: 'thumbs up' }), { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Emoji' })).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });

  it('hides the sidebar while the view is locked and shows it again when unlocked', () => {
    renderApp();
    session.set(inCall());
    session.chat.set({ unread: 2 });
    fireEvent.click(screen.getByRole('button', { name: 'Chat, 2 unread' }));
    expect(screen.getByLabelText('Message everyone')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
    expect(screen.queryByRole('log')).toBeNull();
    expect(screen.queryByLabelText('Message everyone')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Unlock view' }));
    expect(screen.getByLabelText('Message everyone')).toBeTruthy();
  });

  it('puts the capture indicator first in the header icon group', async () => {
    renderApp();
    await settle();
    session.set(inCall());
    const header = document.querySelector('header')!;
    const buttons = within(header).getAllByRole('button');
    expect(buttons[0]?.getAttribute('aria-label')).toMatch(/screen share/);
  });

  it('hides the Pin buttons but keeps the pin while the view is locked', () => {
    renderApp();
    session.set(inCall());
    fireEvent.click(screen.getByRole('button', { name: 'Pin Sam' }));
    expect(screen.getByRole('button', { name: 'Unpin Sam' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
    expect(screen.queryByRole('button', { name: 'Unpin Sam' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pin Rahul' })).toBeNull();
    expect(screen.getByLabelText('Pinned person')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Unlock view' }));
    expect(screen.getByRole('button', { name: 'Unpin Sam' })).toBeTruthy();
  });

  describe('lock in every layout', () => {
    const track = { attach: () => undefined, detach: () => undefined } as AttachableTrack;
    const sharing = (): Partial<CallState> =>
      inCall({
        participants: [
          person('Rahul', true),
          { ...person('Sam'), shareAvailable: true, shareTrack: track },
        ],
      });

    /** Moves the mouse and focus over the call, as a real user would after locking. */
    function poke() {
      const call = screen.getByLabelText('Call');
      fireEvent.pointerMove(call);
      fireEvent.pointerDown(call);
      fireEvent.keyDown(call, { key: 'Shift' });
      for (const figure of call.querySelectorAll('figure')) {
        fireEvent.mouseOver(figure);
        fireEvent.pointerMove(figure);
        fireEvent.focus(figure);
      }
    }

    function expectBare() {
      poke();
      expect(screen.getByTestId('control-bar').hidden).toBe(true);
      expect(screen.queryByRole('toolbar')).toBeNull();
      expect(screen.queryByRole('complementary')).toBeNull();
      expect(screen.queryByRole('button', { name: /^(Pin|Unpin) / })).toBeNull();
      expect(screen.queryByRole('button', { name: /Full window/ })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Stop watching' })).toBeNull();
      expect(screen.queryByText('Stop watching')).toBeNull();
      expect(screen.queryByText(/started sharing/)).toBeNull();
      expect(document.querySelector('figcaption')).toBeNull();
      expect(document.querySelector('header')!.hidden).toBe(true);
      expect(screen.getAllByRole('button', { name: 'Unlock view' })).toHaveLength(1);
    }

    it('no share, sidebar open on people', () => {
      renderApp();
      session.set(inCall());
      fireEvent.click(screen.getByRole('button', { name: /^Show participants/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
      expectBare();
    });

    it('watching a share, with the people strip', () => {
      renderApp();
      session.set(sharing());
      session.set({ participants: sharing().participants! });
      fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
      expectBare();
      fireEvent.click(screen.getByRole('button', { name: 'Unlock view' }));
      expect(screen.getByText('Stop watching')).toBeTruthy();
      expect(screen.getByRole('complementary')).toBeTruthy();
    });

    it('a pinned person with the chat open, restored on the same tab', () => {
      renderApp();
      session.set(inCall());
      fireEvent.click(screen.getByRole('button', { name: 'Pin Sam' }));
      fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
      fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
      expectBare();
      fireEvent.click(screen.getByRole('button', { name: 'Unlock view' }));
      expect(screen.getByLabelText('Message everyone')).toBeTruthy();
    });

    it('locking in full window leaves only the view, and unlocking brings the full window back', () => {
      vi.useFakeTimers();
      renderApp();
      session.set(inCall());
      fireEvent.click(screen.getAllByRole('button', { name: 'Full window' })[0]!);
      fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
      poke();
      const full = screen.getByLabelText('Your video, Rahul');
      expect(full.className).toContain('fixed');
      expect(screen.queryAllByRole('button', { hidden: false })).toHaveLength(0);
      expect(screen.queryByRole('button', { name: 'Close window' })).toBeNull(); // no title bar
      // The way out is named for a moment; a live microphone always stays visible.
      const status = () => screen.getByTestId('bare-status');
      expect(status().textContent).toBe('Ctrl + L or Esc to unlock');
      act(() => vi.advanceTimersByTime(5000));
      expect(status().textContent).toBe('');
      expect(screen.getByLabelText('Microphone is on')).toBeTruthy();
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(full.className).toContain('fixed');
      expect(screen.getByRole('button', { name: 'Exit full window' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Close window' })).toBeTruthy();
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(full.className).not.toContain('fixed');
      vi.useRealTimers();
    });

    it('keeps a person from the people list in full window when locked', () => {
      renderApp();
      session.set(sharing());
      session.set({ participants: sharing().participants! });
      const small = screen.getByLabelText('Your video, Rahul');
      fireEvent.click(within(small).getByRole('button', { name: 'Full window' }));
      fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
      expect(screen.getByLabelText('Your video, Rahul').className).toContain('fixed');
    });

    it('a full window ends when its person leaves, also while locked', () => {
      renderApp();
      session.set(inCall());
      const sam = screen.getByLabelText('Video of Sam');
      fireEvent.click(within(sam).getByRole('button', { name: 'Full window' }));
      fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
      session.set({ participants: [person('Rahul', true)] });
      expect(screen.getByRole('button', { name: 'Unlock view' })).toBeTruthy(); // the title bar is back
    });

    it('your own sharing card shows no Stop sharing control bar button', () => {
      renderApp();
      session.set(inCall({ sharing: true }));
      fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
      poke();
      expect(screen.queryByRole('toolbar')).toBeNull();
    });
  });

  it('pins a watched share, keeps people in a strip, and lets the strip collapse', () => {
    renderApp();
    const track = { attach: () => undefined, detach: () => undefined } as AttachableTrack;
    session.set(
      inCall({
        participants: [
          person('Rahul', true),
          { ...person('Sam'), shareAvailable: true, shareTrack: track },
        ],
      }),
    );
    expect(screen.getByLabelText('Pinned screen')).toBeTruthy();
    expect(screen.getByLabelText('Screen share of Sam')).toBeTruthy();
    expect(screen.getByLabelText('Video of Sam')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Hide participants' }));
    expect(screen.queryByLabelText('Video of Sam')).toBeNull();
    expect(screen.getByLabelText('Screen share of Sam')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Show participants/ }));
    expect(screen.getByLabelText('Video of Sam')).toBeTruthy();
  });

  it('pins a stage while you share your own screen', () => {
    renderApp();
    session.set(inCall({ sharing: true }));
    expect(screen.getByText('Everyone can see your screen now')).toBeTruthy();
    expect(screen.getByLabelText('Video of Sam')).toBeTruthy();
  });

  it('shows only the code but copies the whole invite link, and says Copied', async () => {
    const copyText = vi.fn(async (text: string) => void text);
    setBridge({ copyText });
    renderApp();
    await settle();
    fireEvent.change(nameInput(), { target: { value: 'Rahul' } });
    fireEvent.change(codeInput(), { target: { value: 'ABCDEFGHJK' } });
    fireEvent.click(joinButton());
    await waitFor(() => expect(session.join).toHaveBeenCalled());
    session.set(inCall());
    expect(screen.getByText('ABC-DEFG-HJK')).toBeTruthy();
    expect(screen.queryByText(/hostbridge:/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Copy invite link' }));
    await waitFor(() => expect(copyText).toHaveBeenCalledWith('hostbridge://join/ABCDEFGHJK'));
    expect(await screen.findByText('Copied')).toBeTruthy();
  });

  it('maximizes a video to the whole window and back', () => {
    renderApp();
    session.set(inCall());
    fireEvent.click(screen.getAllByRole('button', { name: 'Full window' })[0]!);
    expect(screen.getByRole('button', { name: 'Exit full window' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Exit full window' })).toBeNull();
  });

  it('stops sharing from the pinned card', () => {
    renderApp();
    session.set(inCall({ sharing: true }));
    const card = screen.getByText('Everyone can see your screen now').parentElement!;
    fireEvent.click(card.querySelector('button')!);
    expect(session.stopShare).toHaveBeenCalledTimes(1);
  });

  it('toggles the microphone with its mapped key and never while Settings is open', async () => {
    renderApp();
    session.set(inCall());
    fireEvent.keyDown(window, { key: 'd', code: 'KeyD', ctrlKey: true });
    expect(session.toggleMicrophone).toHaveBeenCalledTimes(1);
    await openSettings();
    fireEvent.keyDown(window, { key: 'd', code: 'KeyD', ctrlKey: true });
    expect(session.toggleMicrophone).toHaveBeenCalledTimes(1);
  });

  it('shows subtitles as captions, with the getting ready and download states', async () => {
    let emit: (e: { sourceId: string; seq: number; text: string; final: boolean }) => void = () =>
      undefined;
    let status: (s: SubtitleStatus) => void = () => undefined;
    setBridge({
      subtitles: {
        ...window.hostbridge.subtitles,
        onStatus: ((cb: typeof status) => {
          status = cb;
          return () => undefined;
        }) as never,
        onText: ((cb: typeof emit) => {
          emit = cb;
          return () => undefined;
        }) as never,
      },
    });
    renderApp();
    session.set(inCall({ participants: [person('me', true), person('guest')] }));
    await settle();
    fireEvent.click(await screen.findByRole('button', { name: 'Turn captions on' }));
    await settle();
    const captions = () => screen.getByRole('group', { name: 'Captions' }).textContent;
    await act(async () => status({ state: 'loading' }));
    expect(captions()).toBe('Getting captions ready…');
    await act(async () => status({ state: 'downloading', percent: 40 }));
    expect(captions()).toBe('Downloading speech model… 40%');
    await act(async () => {
      status({ state: 'on' });
      emit({ sourceId: 'mic:guest', seq: 1, text: 'What is a closure?', final: true });
    });
    expect(captions()).toBe('What is a closure?');
    expect(screen.queryByRole('region', { name: 'Captions' })).toBeNull();
  });

  it('turns subtitles on and off with the subtitles shortcut', async () => {
    renderApp();
    session.set(inCall({ participants: [person('me', true), person('guest')] }));
    await settle();
    expect(await screen.findByRole('button', { name: 'Turn captions on' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'S', code: 'KeyS', ctrlKey: true, shiftKey: true });
    expect(await screen.findByRole('button', { name: 'Turn captions off' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'S', code: 'KeyS', ctrlKey: true, shiftKey: true });
    expect(await screen.findByRole('button', { name: 'Turn captions on' })).toBeTruthy();
  });

  it('changes a shortcut from the Keyboard shortcuts page', async () => {
    const setShortcut = vi.fn(async (action: string, accelerator: string | null) => ({
      ok: true as const,
      keymap: { ...DEFAULT_KEYMAP, [action]: accelerator ?? 'x' },
    }));
    setBridge({ setShortcut: setShortcut as unknown as HostBridgeApi['setShortcut'] });
    renderApp();
    await settle();
    await openSettings('Keyboard shortcuts');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Change key for Microphone on or off' }),
    );
    fireEvent.keyDown(window, { key: 'm', code: 'KeyM', ctrlKey: true });
    await waitFor(() => expect(setShortcut).toHaveBeenCalledWith('toggleMicrophone', 'Control+M'));
    expect(
      await screen.findByRole('button', { name: 'Reset key for Microphone on or off' }),
    ).toBeTruthy();
  });

  it('picks a device with the custom dropdown', async () => {
    (session.listDevices as ReturnType<typeof vi.fn>).mockResolvedValue({
      audioInputs: [{ id: 'mic-2', label: 'USB Microphone' }],
      audioOutputs: [],
      videoInputs: [],
    });
    renderApp();
    await settle();
    await openSettings('Sound & video');
    const button = await screen.findByRole('button', { name: /Microphone/ });
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('option', { name: /USB Microphone/ }));
    expect(session.setDevice).toHaveBeenCalledWith('audioinput', 'mic-2');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('shows the off state clearly', () => {
    renderApp();
    session.set(inCall({ micEnabled: false, cameraEnabled: false }));
    expect(
      screen.getByRole('button', { name: 'Turn microphone on' }).getAttribute('aria-pressed'),
    ).toBe('false');
    expect(
      screen.getByRole('button', { name: 'Turn camera on' }).getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('shows the mic as off when the host muted it, and on again when it is back', () => {
    renderApp();
    session.set(inCall({ micEnabled: false }));
    const off = screen.getByRole('button', { name: 'Turn microphone on' });
    expect(off.getAttribute('aria-pressed')).toBe('false');
    session.set({ micEnabled: true });
    expect(
      screen.getByRole('button', { name: 'Turn microphone off' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('blocks the camera button while the host has cameras off, and frees it after', () => {
    renderApp();
    session.set(inCall({ cameraEnabled: false, cameraAllowed: false }));
    const blocked = screen.getByRole('button', { name: /the host turned cameras off/i });
    expect((blocked as HTMLButtonElement).disabled).toBe(true);
    expect(blocked.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('The host turned cameras off')).toBeTruthy();
    session.set({ cameraAllowed: true });
    const free = screen.getByRole('button', { name: 'Turn camera on' });
    expect((free as HTMLButtonElement).disabled).toBe(false);
  });

  it('blocks the microphone button while the host has microphones off, and frees it after', () => {
    renderApp();
    session.set(inCall({ micEnabled: false, micAllowed: false }));
    const blocked = screen.getByRole('button', { name: /the host turned microphones off/i });
    expect((blocked as HTMLButtonElement).disabled).toBe(true);
    expect(blocked.className).toContain('disabled:opacity-50');
    expect(screen.getByText('The host turned microphones off')).toBeTruthy();
    session.set({ micAllowed: true });
    const free = screen.getByRole('button', { name: 'Turn microphone on' });
    expect((free as HTMLButtonElement).disabled).toBe(false);
  });

  it('tells you when it is waiting for others, and when it is reconnecting', () => {
    renderApp();
    session.set(inCall({ participants: [person('Rahul', true)] }));
    expect(screen.getByText(/Waiting for others/)).toBeTruthy();
    session.set({ status: 'reconnecting' });
    expect(screen.getByRole('status').textContent).toContain('Reconnecting');
  });

  it('shows the waiting note only while alone, in the flow and not over the video', () => {
    renderApp();
    session.set(inCall({ participants: [person('Rahul', true)] }));
    const note = screen.getByText(/Waiting for others/);
    expect(note.getAttribute('role')).toBe('status');
    expect(note.className).not.toMatch(/absolute/);
    session.set(inCall({ participants: [person('Rahul', true), person('Sam', false)] }));
    expect(screen.queryByText(/Waiting for others/)).toBeNull();
  });

  it('explains a microphone taken by another app', () => {
    renderApp();
    session.set(inCall({ error: { kind: 'device_in_use', device: 'microphone' } }));
    const message = screen.getByRole('alert').textContent ?? '';
    expect(message).toContain('another app');
    expect(message).toContain('exclusive');
  });

  it('explains a device that stopped working during the call', () => {
    renderApp();
    session.set(
      inCall({ micEnabled: false, error: { kind: 'device_lost', device: 'microphone' } }),
    );
    const message = screen.getByRole('alert').textContent ?? '';
    expect(message).toContain('microphone stopped working');
    expect(screen.getByRole('button', { name: 'Turn microphone on' })).toBeTruthy();
  });

  it('marks your own tile with a separate (you) element, so a name cannot fake it', () => {
    renderApp();
    session.set(inCall({ participants: [person('Rahul', true), person('Sam (you)')] }));
    const own = screen.getByLabelText('Your video, Rahul');
    expect(within(own).getByText('(you)').tagName).toBe('SPAN');
    // Someone else who calls themselves "Sam (you)" gets no (you) element, and a screen reader
    // hears "Video of ...", never "Your video".
    const other = screen.getByLabelText('Video of Sam (you)');
    expect(within(other).queryByText('(you)')).toBeNull();
    expect(other.getAttribute('aria-label')).not.toMatch(/^Your video/);
  });

  it('shows the lost connection and returns to the join form', () => {
    renderApp();
    session.set({ status: 'disconnected', error: { kind: 'connection_lost' } });
    expect(screen.getByRole('alert').textContent).toContain('connection to the call was lost');
    expect(nameInput()).toBeTruthy();
  });

  it('attaches video and audio tracks to elements and detaches them when they go away', () => {
    const video: AttachableTrack = { attach: vi.fn(), detach: vi.fn() };
    const audio: AttachableTrack = { attach: vi.fn(), detach: vi.fn() };
    renderApp();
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
    renderApp();
    session.set(inCall({ participants: [person('Rahul', true, { audioTrack: own })] }));
    expect(own.attach).not.toHaveBeenCalled();
  });
});

describe('accounts', () => {
  it('checks the saved sign-in at start and shows a waiting message until then', () => {
    auth.state = { ...SIGNED_OUT, status: 'loading' };
    renderApp();
    expect(auth.restore).toHaveBeenCalled();
    expect(screen.getByText('Checking your sign-in…')).toBeTruthy();
  });

  it('offers guest join and sign in together when signed out', () => {
    renderApp();
    expect(screen.getByRole('heading', { name: 'Join a call' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in to create rooms' })).toBeTruthy();
    expect(screen.queryByLabelText('Email')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Create room' })).toBeNull();
  });

  it('signs in with a trimmed, lower-case email', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in to create rooms' }));
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' Olly@Example.com ' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'whatever' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(auth.login).toHaveBeenCalledWith('olly@example.com', 'whatever'));
  });

  it('registers only with a long enough password and a name', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in to create rooms' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'olly@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } });
    fireEvent.change(screen.getByLabelText('Your name', { selector: '#account-name' }), {
      target: { value: 'Olly' },
    });
    const submit = screen.getByRole('button', { name: 'Create account' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'a-long-enough-password' },
    });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() =>
      expect(auth.register).toHaveBeenCalledWith(
        'olly@example.com',
        'a-long-enough-password',
        'Olly',
      ),
    );
  });

  it('shows a plain-language sign-in error', () => {
    auth.state = { ...SIGNED_OUT, error: 'wrong_credentials' };
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in to create rooms' }));
    expect(screen.getByRole('alert').textContent).toContain('email or password is not right');
  });

  it('shows who is signed in, Create room, and no name field when signed in', () => {
    auth.state = SIGNED_IN;
    renderApp();
    expect(screen.getByLabelText('Signed in as Olly')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create room' })).toBeTruthy();
    expect(screen.queryByLabelText('Your name')).toBeNull();
  });

  it('creates a room, joins it as the account, and shows the owner controls', async () => {
    auth.state = SIGNED_IN;
    renderApp();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Create room' }));
    await waitFor(() => expect(session.join).toHaveBeenCalled());
    expect(rooms.createRoom).toHaveBeenCalledWith('access-token');
    expect(session.join).toHaveBeenCalledWith({
      apiUrl: 'http://127.0.0.1:8787',
      livekitUrl: 'ws://127.0.0.1:7880',
      code: 'ABCDEFGHJK',
      displayName: 'Olly',
      accessToken: 'access-token',
      getAccessToken: expect.any(Function),
    });
    session.set({
      status: 'connected',
      participants: [person('user:11111111-1111-4111-8111-111111111111', true), person('Gus')],
    });
    rooms.listMyRooms.mockResolvedValue([
      { code: 'ABCDEFGHJK', expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
    ]);
    await openSettings('My rooms');
    // The room can be ended here; its admin controls are in the call only.
    expect(await screen.findByRole('button', { name: /^End room/ })).toBeTruthy();
    const mine = within(screen.getByRole('region', { name: 'My rooms' }));
    expect(mine.queryByRole('button', { name: /Lock|Remove|Controls/ })).toBeNull();
  });

  it('shows a clear message when the room limit is reached', async () => {
    auth.state = SIGNED_IN;
    rooms.createRoom.mockRejectedValueOnce(new ApiError(403, 'forbidden'));
    renderApp();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Create room' }));
    expect((await screen.findByRole('alert')).textContent).toContain('limit of 3 open rooms');
    expect(screen.getByRole('button', { name: 'Manage rooms' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(session.join).not.toHaveBeenCalled();
  });

  it('does not show owner controls to someone who only joined a room', async () => {
    auth.state = SIGNED_IN;
    renderApp();
    await settle();
    fireEvent.change(codeInput(), { target: { value: 'ABCDEFGHJK' } });
    await waitFor(() => expect(joinButton().disabled).toBe(false));
    fireEvent.click(joinButton());
    await waitFor(() => expect(session.join).toHaveBeenCalled());
    session.set({ status: 'connected', participants: [person('Olly', true), person('Gus')] });
    expect(screen.queryByRole('button', { name: 'Show admin controls' })).toBeNull();
  });

  it('leaves the call and signs out', async () => {
    auth.state = SIGNED_IN;
    renderApp();
    await openSettings('Your account');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(auth.logout).toHaveBeenCalled());
    expect(session.leave).toHaveBeenCalled();
  });

  it('explains being removed or the room being ended', () => {
    renderApp();
    session.set({ status: 'disconnected', error: { kind: 'removed' } });
    expect(screen.getByRole('alert').textContent).toContain('owner removed you');
    session.set({ error: { kind: 'room_ended' } });
    expect(screen.getByRole('alert').textContent).toContain('owner ended');
  });
});

describe('owner controls', () => {
  async function ownerInCall() {
    auth.state = SIGNED_IN;
    renderApp();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Create room' }));
    await waitFor(() => expect(session.join).toHaveBeenCalled());
    session.set({ status: 'connected', participants: [person('Olly', true)] });
    rooms.listMyRooms.mockResolvedValue([
      { code: 'ABCDEFGHJK', expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
    ]);
    await openSettings('My rooms');
    await screen.findByRole('button', { name: /^End room/ });
  }

  it('asks for confirmation before ending the room, then leaves', async () => {
    await ownerInCall();
    fireEvent.click(screen.getByRole('button', { name: /^End room/ }));
    expect(rooms.endRoom).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(rooms.endRoom).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^End room/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Yes, end/ }));
    await waitFor(() => expect(rooms.endRoom).toHaveBeenCalledWith('ABCDEFGHJK', 'access-token'));
    await waitFor(() => expect(session.leave).toHaveBeenCalled());
  });

  it('says so when an action fails', async () => {
    rooms.endRoom.mockRejectedValueOnce(new ApiError(0, null));
    await ownerInCall();
    fireEvent.click(screen.getByRole('button', { name: /^End room/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Yes, end/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Could not');
  });
});

describe('room owner in the sidebar', () => {
  const OLLY = person('Olly', true);
  async function enter(asOwner: boolean) {
    if (asOwner) {
      auth.state = SIGNED_IN;
      renderApp();
      await settle();
      fireEvent.click(screen.getByRole('button', { name: 'Create room' }));
    } else {
      renderApp();
      await settle();
      fireEvent.change(nameInput(), { target: { value: 'Gus' } });
      fireEvent.change(codeInput(), { target: { value: 'ABCDEFGHJK' } });
      fireEvent.click(joinButton());
    }
    await waitFor(() => expect(session.join).toHaveBeenCalled());
    session.set({ status: 'connected', participants: [OLLY, person('Gus')] });
    fireEvent.click(screen.getByRole('button', { name: /^Show participants/ }));
  }
  const openAdmin = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Show admin controls' }));

  it('gives the owner room switches and Remove buttons, optimistic with rollback', async () => {
    await enter(true);
    openAdmin();
    const lock = screen.getByRole('button', { name: 'Lock room' });
    expect(lock.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(lock);
    expect(lock.getAttribute('aria-pressed')).toBe('true'); // at once
    await waitFor(() =>
      expect(rooms.setRoomLocked).toHaveBeenCalledWith('ABCDEFGHJK', true, 'access-token'),
    );

    rooms.setChatClosed.mockRejectedValueOnce(new ApiError(0, null));
    const close = screen.getByRole('button', { name: 'Lock chat' });
    fireEvent.click(close);
    expect((await screen.findByRole('alert')).textContent).toContain('Could not reach the service');
    expect(close.getAttribute('aria-pressed')).toBe('false'); // rolled back
  });

  it('removes a person from the people list with the Remove icon, after a confirmation', async () => {
    await enter(true);
    openAdmin();
    expect(screen.queryByRole('button', { name: 'Remove Olly' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Gus from the room' }));
    expect(rooms.removeParticipant).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole('alertdialog', { name: 'Remove Gus from the room?' })).getByRole(
        'button',
        {
          name: 'Remove',
        },
      ),
    );
    await waitFor(() =>
      expect(rooms.removeParticipant).toHaveBeenCalledWith(
        'ABCDEFGHJK',
        OTHER.identity,
        'access-token',
      ),
    );
  });

  it('shows none of it to someone who is not the owner, and hides it while locked', async () => {
    await enter(false);
    expect(screen.queryByRole('button', { name: /admin controls/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Room settings' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lock room' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
    cleanup();
    session = new FakeSession();
    await enter(true);
    openAdmin();
    expect(screen.getByRole('button', { name: 'Lock room' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
    expect(screen.queryByRole('button', { name: 'Lock room' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Unlock view' }));
    expect(screen.getByRole('button', { name: 'Lock room' })).toBeTruthy();
  });

  it('gives the room owner the Admin tab after joining by typing the room code', async () => {
    auth.state = SIGNED_IN;
    renderApp();
    await settle();
    fireEvent.change(codeInput(), { target: { value: 'ABCDEFGHJK' } });
    fireEvent.click(joinButton());
    await waitFor(() => expect(session.join).toHaveBeenCalled());
    session.set({ status: 'connected', participants: [OLLY, person('Gus')] });
    fireEvent.click(screen.getByRole('button', { name: /^Show participants/ }));
    // Not known as the owner yet: no Admin tab.
    expect(screen.queryByRole('button', { name: 'Show admin controls' })).toBeNull();
    // The room data names this account as the owner (a signed-in user, not a guest or someone else).
    session.chat.set({ ownerIdentity: `user:${SIGNED_IN.user?.id}` });
    expect(await screen.findByRole('button', { name: 'Show admin controls' })).toBeTruthy();
  });

  it('does not give the Admin tab to a signed-in user who does not own the room', async () => {
    auth.state = SIGNED_IN;
    renderApp();
    await settle();
    fireEvent.change(codeInput(), { target: { value: 'ABCDEFGHJK' } });
    fireEvent.click(joinButton());
    await waitFor(() => expect(session.join).toHaveBeenCalled());
    session.set({ status: 'connected', participants: [OLLY, person('Gus')] });
    session.chat.set({ ownerIdentity: 'user:99999999-9999-4999-8999-999999999999' });
    expect(screen.queryByRole('button', { name: 'Show admin controls' })).toBeNull();
  });

  it('keeps host actions off the Participants list and puts them in their own Admin tab', async () => {
    await enter(true);
    // Participants tab: plain, no host buttons.
    expect(screen.queryByRole('button', { name: /^Turn off microphone for Gus/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove Gus from the room' })).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Show admin controls' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(
      screen.getByRole('button', { name: 'Hide admin controls' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByRole('complementary', { name: 'Admin' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Turn off mics' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Remove Gus from the room' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide admin controls' }));
    expect(screen.queryByRole('complementary', { name: 'Admin' })).toBeNull();
  });

  it('disables the composer for guests while the chat is closed, but not for the owner', async () => {
    await enter(false);
    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    session.chat.set({
      chatClosed: true,
      items: [{ id: 'c', kind: 'chat-closed', at: Date.UTC(2026, 0, 1, 6, 53) }],
    });
    expect(screen.getByRole('status').textContent).toContain('The owner closed the chat.');
    expect(screen.getByLabelText('Message everyone').getAttribute('aria-disabled')).toBe('true');
    expect((screen.getByRole('button', { name: 'Attach' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText('Chat closed by the owner at 12:23 PM')).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText('Message everyone'), { key: 'Enter' });
    expect(session.chat.send).not.toHaveBeenCalled();

    cleanup();
    session = new FakeSession();
    await enter(true);
    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    session.chat.set({ chatClosed: true });
    expect(screen.getByText('Chat is closed for others')).toBeTruthy();
    const box = screen.getByLabelText('Message everyone');
    expect(box.getAttribute('aria-disabled')).toBeNull();
    writeMessage(box, 'hi');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(session.chat.send).toHaveBeenCalledWith('hi');
  });
});

describe('chat sender tags', () => {
  const OWNER_ID = 'user:11111111-1111-4111-8111-111111111111';
  const message = (id: string, senderId: string, senderName: string) =>
    ({
      id,
      kind: 'message',
      senderId,
      senderName,
      isLocal: false,
      text: `from ${id}`,
      at: Date.UTC(2026, 0, 1, 6, 40),
    }) as const;

  it('tags the owner and guests, from the identity and not from the name', () => {
    renderApp();
    session.set({
      status: 'connected',
      participants: [person('Rahul', true), person('Sam')],
    });
    session.chat.set({
      ownerIdentity: OWNER_ID,
      items: [
        message('a', OWNER_ID, 'Alice'),
        message('b', 'guest:22222222-2222-4222-8222-222222222222', 'Bob'),
        message('c', 'guest:33333333-3333-4333-8333-333333333333', 'Alice'), // looks like the owner
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    const rows = within(screen.getByRole('log')).getAllByRole('listitem');
    expect(rows[0]?.textContent).toContain('Owner');
    expect(rows[0]?.textContent).not.toContain('Guest');
    expect(rows[0]?.textContent).toContain('Alice, owner'); // for screen readers
    expect(rows[1]?.textContent).toContain('Guest');
    expect(rows[1]?.textContent).toContain('Bob, guest');
    expect(rows[2]?.textContent).toContain('Guest');
    expect(rows[2]?.textContent).not.toContain('Owner');
  });

  it('tags a signed-in non-owner with nothing, and never tags your own lines', () => {
    renderApp();
    session.set({ status: 'connected', participants: [person('Rahul', true), person('Sam')] });
    session.chat.set({
      items: [
        message('a', 'user:99999999-9999-4999-8999-999999999999', 'Dana'),
        { ...message('b', 'guest:x', 'Me'), isLocal: true },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    const rows = within(screen.getByRole('log')).getAllByRole('listitem');
    expect(rows[0]?.textContent).not.toMatch(/Owner|Guest/);
    expect(rows[1]?.textContent).not.toMatch(/Owner|Guest/);
  });
});

describe('direct messages home', () => {
  function renderWithDm() {
    const api = fakeApi();
    const dm = new DmStore({
      api,
      getAccessToken: async () => 'access-token',
      refreshAccessToken: async () => 'access-token',
      signOut: () => undefined,
    });
    render(<App session={session} auth={auth} rooms={rooms} dm={dm} />);
    return { api, dm };
  }

  it('shows the conversation list when signed in and keeps Create room under Rooms', async () => {
    auth.state = SIGNED_IN;
    const { dm } = renderWithDm();
    await settle();
    // The app opens on Rooms ("Start or join a call"); messages are one click away.
    expect(screen.getByRole('button', { name: 'Create room' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Direct Messages/ }));
    expect(await screen.findByRole('list', { name: 'Conversations' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create room' })).toBeNull();
    dm.stop();
  });

  it('starts a voice call from a conversation with the camera off', async () => {
    auth.state = SIGNED_IN;
    const { api, dm } = renderWithDm();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^Direct Messages/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Ana/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Start voice call with Ana' }));
    await waitFor(() => expect(session.join).toHaveBeenCalled());
    expect(api.startCall).toHaveBeenCalledWith('access-token', CONV, 'voice');
    expect(session.join).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'ABCDEFGHJK',
        startCamera: false,
        accessToken: 'access-token',
      }),
    );
    // It rings on this side until somebody answers, and not again when they leave.
    vi.mocked(tone.playCalling).mockClear();
    session.set({ status: 'connecting' });
    expect(tone.playCalling).not.toHaveBeenCalled();
    session.set({ status: 'connected', participants: [person('Olly', true)] });
    expect(tone.playCalling).toHaveBeenCalledTimes(1);
    session.set({ participants: [person('Olly', true), person('Ana')] });
    session.set({ participants: [person('Olly', true)] });
    expect(tone.playCalling).toHaveBeenCalledTimes(1);
    dm.stop();
  });

  it('shows the caller screen on the Rooms home with no conversation open, with default alerts', async () => {
    auth.state = SIGNED_IN;
    const { api, dm } = renderWithDm();
    const invite = msg('7', {
      kind: 'call_invite',
      text: null,
      roomCode: 'KLMNPQRSTV',
      callMedia: 'voice',
      createdAt: new Date().toISOString(),
    });
    api.conversations.mockResolvedValue([conv()]);
    // The background sync (not an open chat) delivers the invitation.
    api.sync.mockResolvedValueOnce({
      messages: [invite],
      conversations: [],
      cursor: '7',
      hasMore: false,
    });
    await settle();
    const prompt = await screen.findByRole('alertdialog', { name: /Incoming voice call from Ana/ });
    expect(prompt.parentElement).toBe(document.body);
    expect(screen.getByRole('button', { name: 'Create room' })).toBeTruthy();
    dm.stop();
  });

  async function ringWhileInCall(host: boolean) {
    auth.state = SIGNED_IN;
    const { api, dm } = renderWithDm();
    const invite = msg('7', {
      kind: 'call_invite',
      text: null,
      roomCode: 'KLMNPQRSTV',
      callMedia: 'voice',
      createdAt: new Date().toISOString(),
    });
    api.conversations.mockResolvedValue([conv()]);
    api.sync.mockResolvedValueOnce({
      messages: [invite],
      conversations: [],
      cursor: '7',
      hasMore: false,
    });
    await settle();
    await screen.findByRole('alertdialog', { name: /Incoming voice call from Ana/ });
    fireEvent.change(codeInput(), { target: { value: 'ABCDEFGHJK' } });
    fireEvent.click(joinButton());
    await waitFor(() => expect(session.join).toHaveBeenCalled());
    session.set({ status: 'connected', participants: [person('Rahul', true), person('Gus')] });
    if (host) session.chat.set({ ownerIdentity: `user:${SIGNED_IN.user?.id}` });
    return { api, dm };
  }

  it('busy host: offers Add to this call, which sends the room link once', async () => {
    const { api, dm } = await ringWhileInCall(true);
    const add = await screen.findByRole('button', { name: 'Add to this call' });
    expect(screen.queryByRole('button', { name: /Accept/ })).toBeNull();
    fireEvent.click(add);
    fireEvent.click(add);
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(1));
    expect(api.send).toHaveBeenCalledWith(
      'access-token',
      CONV,
      'hostbridge://join/ABCDEFGHJK',
      expect.any(String),
    );
    dm.stop();
  });

  it('busy non-host: only Decline, which sends a short busy text to the caller', async () => {
    const { api, dm } = await ringWhileInCall(false);
    await screen.findByText('You are in a call');
    expect(screen.queryByRole('button', { name: 'Add to this call' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Accept/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Decline/ }));
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(1));
    expect(api.send).toHaveBeenCalledWith(
      'access-token',
      CONV,
      'I am in another call, I will call you back',
      expect.any(String),
    );
    dm.stop();
  });

  it('joins an invitation card with the camera on for a video call', async () => {
    auth.state = SIGNED_IN;
    const { api, dm } = renderWithDm();
    api.messages.mockResolvedValue({
      messages: [
        msg('6', { kind: 'call_invite', text: null, roomCode: 'KLMNPQRSTV', callMedia: 'video' }),
      ],
      nextBefore: null,
    });
    api.conversations.mockResolvedValue([conv()]);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^Direct Messages/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Ana/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Join video call' }));
    await waitFor(() => expect(session.join).toHaveBeenCalled());
    expect(session.join).toHaveBeenCalledWith(expect.objectContaining({ code: 'KLMNPQRSTV' }));
    expect((session.join as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).not.toHaveProperty(
      'startCamera',
    );
    dm.stop();
  });
});

describe('browser mode', () => {
  const connected: Partial<CallState> = {
    status: 'connected',
    micEnabled: true,
    participants: [person('Rahul', true)],
  };
  let shortcut: ((action: 'toggleMicrophone') => void) | null = null;
  const bridge = () => window.hostbridge.browser;
  const toggle = () => screen.getByRole('button', { name: 'Browser' });

  function setup(signedIn = true) {
    setBridge();
    window.hostbridge.browser.onShortcut = (listener) => {
      shortcut = listener;
      return () => {
        shortcut = null;
      };
    };
    if (signedIn) auth.state = SIGNED_IN;
    renderApp();
  }

  it('has a header button that toggles it, and ends with the call', async () => {
    setup(false);
    await settle();
    session.set(connected);
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    await act(async () => {
      fireEvent.click(toggle());
    });
    expect(bridge().open).toHaveBeenCalledTimes(1);
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('region', { name: 'Browser' })).toBeTruthy();
    expect(screen.queryByTestId('waiting-note')).toBeNull();
    session.set({ status: 'disconnected', participants: [] });
    expect(bridge().close).toHaveBeenCalledTimes(1);
    session.set(connected);
    expect(screen.queryByRole('region', { name: 'Browser' })).toBeNull();
  });

  it('runs a key forwarded from the website once, and not while Settings is open', async () => {
    setup(false);
    await settle();
    session.set(connected);
    act(() => shortcut?.('toggleMicrophone'));
    expect(session.toggleMicrophone).toHaveBeenCalledTimes(1);
    await openSettings();
    expect(shortcut).toBeNull();
  });

  it('puts the state pill and the ways out in the title bar while the website covers the page', async () => {
    setup(false);
    await settle();
    session.set(connected);
    await act(async () => {
      fireEvent.click(toggle());
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Full window' }));
    });
    const bar = screen.getByRole('button', { name: 'Close window' }).parentElement!.parentElement!;
    expect(bar.contains(screen.getByTestId('locked-pill'))).toBe(true);
    const exits = screen.getAllByRole('button', { name: 'Exit full window' });
    await act(async () => {
      fireEvent.click(exits.find((button) => bar.contains(button))!);
    });
    expect(screen.queryByTestId('locked-pill')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lock view' }));
    expect(bar.contains(screen.getByRole('button', { name: 'Unlock view' }))).toBe(true);
    expect(bar.contains(screen.getByTestId('locked-pill'))).toBe(true);
  });

  it('can be locked in full window, stays full, and still shows that you share', async () => {
    setup(false);
    await settle();
    session.set({ ...connected, sharing: true });
    await act(async () => {
      fireEvent.click(toggle());
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Full window' }));
    });
    const bar = screen.getByRole('button', { name: 'Close window' }).parentElement!.parentElement!;
    const region = () => screen.getByRole('region', { name: 'Call' });
    fireEvent.click(within(bar).getByRole('button', { name: 'Lock view' }));
    expect(region().className).toContain('fixed');
    expect(screen.getByTestId('browser-bar').hidden).toBe(true);
    // Only the website, under a thin row that says what is live: sharing is never hidden.
    expect(screen.queryByRole('button', { name: 'Close window' })).toBeNull();
    expect(
      within(screen.getByTestId('bare-status')).getByLabelText('Sharing your screen'),
    ).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getAllByRole('button', { name: 'Lock view' })).toHaveLength(1);
    expect(region().className).toContain('fixed');
  });

  it('keeps the call in this window while the browser is in its own', async () => {
    setup(false);
    vi.mocked(bridge().open).mockResolvedValue({
      ...CLOSED_BROWSER_STATE,
      open: true,
      detached: true,
    });
    await settle();
    session.set(connected);
    await act(async () => {
      fireEvent.click(toggle());
    });
    expect(bridge().open).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('region', { name: 'Browser' })).toBeNull();
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggle());
    expect(bridge().close).toHaveBeenCalledTimes(1);
  });
});
