import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_HOST, APP_SCHEME, EXTERNAL_LINK_IDS, IPC } from '@hostbridge/shared';

type Handler = (event: unknown, payload?: unknown) => Promise<unknown>;

const h = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, payload?: unknown) => Promise<unknown>>(),
  display: undefined as undefined | ((req: unknown, cb: (v: unknown) => void) => void),
  writeText: vi.fn(),
  openExternal: vi.fn<(url: string) => Promise<void>>(async () => undefined),
}));

vi.mock('electron', () => ({
  app: { isPackaged: true, getVersion: () => '1.2.3' },
  clipboard: { writeText: (t: string) => h.writeText(t) },
  desktopCapturer: { getSources: vi.fn(async () => []) },
  ipcMain: { handle: (c: string, fn: Handler) => h.handlers.set(c, fn) },
  session: {
    defaultSession: { setDisplayMediaRequestHandler: (fn: typeof h.display) => (h.display = fn) },
  },
  shell: { openPath: vi.fn(async () => ''), openExternal: (u: string) => h.openExternal(u) },
}));

import { desktopCapturer } from 'electron';
import { registerIpcHandlers } from './ipc';

const mainFrame = { origin: `${APP_SCHEME}://${APP_HOST}` };
const webContents = { mainFrame, send: vi.fn() };
const win = {
  webContents,
  on: vi.fn(),
  isDestroyed: () => false,
  isMaximized: () => false,
  isContentProtected: () => true,
  getOpacity: () => 1,
  getMediaSourceId: () => 'window:own',
  setContentProtection: vi.fn(),
  setOpacity: vi.fn(),
  minimize: vi.fn(),
  maximize: vi.fn(),
  unmaximize: vi.fn(),
  close: vi.fn(),
};
const keymap = { get: vi.fn(() => ({})), set: vi.fn(() => ({ ok: true })) };
const store = {
  save: vi.fn(async () => true),
  load: vi.fn(async () => null),
  clear: vi.fn(async () => undefined),
};
const settings = { saveOpacity: vi.fn(), saveAlwaysOnTop: vi.fn(), saveCaptureHidden: vi.fn() };
const capture = {
  get: vi.fn(() => true),
  set: vi.fn((on: boolean) => on),
  subscribe: vi.fn(() => () => undefined),
};
const keyEnabled = {
  get: vi.fn(() => ({})),
  set: vi.fn(async () => ({ ok: true, enabled: {} })),
};
const alwaysOnTop = { get: vi.fn(() => true), set: vi.fn((on: boolean) => on) };
const links = { takePending: vi.fn(() => null) };
const clickThrough = { get: vi.fn(() => false), set: vi.fn((on: boolean) => on) };
const log = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  write: vi.fn(),
  file: 'C:/logs/app.log',
};

const good = { sender: webContents, senderFrame: mainFrame };

const validPayloads: Record<string, unknown> = {
  [IPC.setContentProtection]: true,
  [IPC.setOpacity]: 0.9,
  [IPC.windowControl]: 'minimize',
  [IPC.setClickThrough]: true,
  [IPC.setAlwaysOnTop]: false,
  [IPC.selectCaptureSource]: 'screen:1:0',
  [IPC.log]: { level: 'info', scope: 'ui', message: 'hi' },
  [IPC.copyText]: 'ABC',
  [IPC.openExternalLink]: 'get-assemblyai-key',
  [IPC.copySubtitleText]: 'hello there',
  [IPC.setShortcut]: { action: 'toggleClickThrough', accelerator: null },
  [IPC.setKeyEnabled]: { action: 'toggleCaptureVisibility', enabled: true },
  [IPC.login]: { email: 'o@example.com', password: 'a-password' },
  [IPC.register]: { email: 'o@example.com', password: 'a-long-password', displayName: 'Olly' },
};

const badPayloads: Record<string, unknown[]> = {
  [IPC.setContentProtection]: ['yes', undefined, 1],
  [IPC.setOpacity]: ['x', 5, -1, undefined],
  [IPC.windowControl]: ['explode', 1, undefined],
  [IPC.setClickThrough]: ['x', undefined],
  [IPC.setAlwaysOnTop]: ['x', 1, undefined],
  [IPC.selectCaptureSource]: [123, '', 'x'.repeat(201), undefined],
  [IPC.log]: [{}, { level: 'trace', scope: 's', message: 'm' }, 'text', undefined],
  [IPC.copyText]: [123, '', 'x'.repeat(65), undefined],
  [IPC.openExternalLink]: ['https://evil.example', 'get-gemini-key', '', 5, undefined],
  [IPC.copySubtitleText]: [123, '', undefined],
  [IPC.setShortcut]: [{}, { action: 'nope', accelerator: null }, 'x', undefined],
  [IPC.setKeyEnabled]: [
    {},
    { action: 'nope', enabled: true },
    { action: 'toggleWindow', enabled: 'yes' },
    { action: 'toggleWindow' },
    undefined,
  ],
  [IPC.login]: [
    {},
    'text',
    undefined,
    { email: 'nope', password: 'x' },
    { email: 'o@example.com', password: '' },
    { email: 'o@example.com', password: 'x'.repeat(129) },
  ],
  [IPC.register]: [
    {},
    undefined,
    { email: 'o@example.com', password: 'short', displayName: 'Olly' },
    { email: 'o@example.com', password: 'a-long-password' },
    { email: 'bad', password: 'a-long-password', displayName: 'Olly' },
  ],
};

const noPayload = [
  IPC.getAppInfo,
  IPC.getConfig,
  IPC.getAlwaysOnTop,
  IPC.refreshSession,
  IPC.clearRefreshToken,
  IPC.listCaptureSources,
  IPC.getKeymap,
  IPC.getKeyEnabled,
  IPC.takePendingLink,
  IPC.getWindowState,
  IPC.openLogs,
];

const call = (channel: string, event: unknown, payload?: unknown) => {
  const fn = h.handlers.get(channel);
  if (!fn) throw new Error(`no handler for ${channel}`);
  return fn(event, payload);
};

describe('IPC handlers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.handlers.clear();
    registerIpcHandlers(
      win as never,
      { apiUrl: 'https://api.example.com', livekitUrl: 'wss://lk.example.com' } as never,
      store as never,
      keymap as never,
      settings as never,
      links as never,
      clickThrough as never,
      log as never,
      alwaysOnTop as never,
      capture as never,
      keyEnabled as never,
    );
  });

  it('registers a handler for every invoke channel and no other', () => {
    const events = [
      IPC.opacityChanged,
      IPC.clickThroughChanged,
      IPC.joinLink,
      IPC.windowState,
      IPC.windowVisibility,
      // Subtitle channels are registered by registerSubtitleIpc (subtitles/ipc.ts), not here.
      // subtitlesStatus is an event main sends; subtitlesPort is a one-way ipcMain.on message.
      IPC.subtitlesStatus,
      IPC.subtitlesPort,
      IPC.subtitlesStart,
      IPC.subtitlesStop,
      IPC.subtitlesGetStatus,
      IPC.subtitlesListModels,
      IPC.subtitlesSelectModel,
      IPC.subtitlesDownloadModel,
      IPC.subtitlesCancelDownload,
      IPC.subtitlesRemoveModel,
      IPC.subtitlesModelInfo,
      IPC.subtitlesGetCloudState,
      IPC.subtitlesSetEngine,
      IPC.subtitlesAddKey,
      IPC.subtitlesRenameKey,
      IPC.subtitlesRemoveKey,
      IPC.subtitlesMoveKey,
      IPC.subtitlesRecheckKeys,
      IPC.subtitlesCloudState,
      // Update channels are registered by registerUpdateIpc (updater-ipc.ts); updatesStatus is an event.
      IPC.updatesGetStatus,
      IPC.updatesCheck,
      IPC.updatesDownload,
      IPC.updatesInstall,
      IPC.updatesStatus,
      // Environment channels are registered by registerEnvironmentIpc (environment-ipc.ts).
      IPC.getEnvironmentState,
      IPC.setEnvironmentSelection,
      IPC.checkServerAddress,
      IPC.checkServer,
      IPC.addServer,
      IPC.removeServer,
      // Alert channels are registered by registerAlertIpc (alert-ipc.ts).
      IPC.getAlertPrefs,
      IPC.setAlertPrefs,
      IPC.restartApp,
    ];
    const expected = Object.values(IPC).filter((c) => !events.includes(c as never));
    expect([...h.handlers.keys()].sort()).toEqual([...expected].sort());
  });

  it('accepts a trusted sender with a valid payload', async () => {
    for (const [channel, payload] of Object.entries(validPayloads)) {
      await expect(call(channel, good, payload), channel).resolves.not.toThrow;
    }
    for (const channel of noPayload) await call(channel, good);
    expect(win.setOpacity).toHaveBeenCalledWith(0.9);
    expect(h.writeText).toHaveBeenCalledWith('ABC');
    expect(alwaysOnTop.set).toHaveBeenCalledWith(false);
    expect(capture.set).toHaveBeenCalledWith(true);
    expect(keyEnabled.set).toHaveBeenCalledWith('toggleCaptureVisibility', true);
  });

  it('maps every external link id to an https URL and opens only that', async () => {
    for (const id of EXTERNAL_LINK_IDS) {
      h.openExternal.mockClear();
      await call(IPC.openExternalLink, good, id);
      expect(h.openExternal).toHaveBeenCalledTimes(1);
      const calls = h.openExternal.mock.calls as unknown as string[][];
      expect(calls[0]?.[0]).toMatch(/^https:\/\//);
    }
    h.openExternal.mockClear();
    await expect(
      call(IPC.openExternalLink, { sender: {}, senderFrame: mainFrame }, 'get-assemblyai-key'),
    ).rejects.toThrow();
    expect(h.openExternal).not.toHaveBeenCalled();
  });

  it('reports the capture state in the window state', async () => {
    await expect(call(IPC.getWindowState, good)).resolves.toEqual({
      maximized: false,
      captureHidden: true,
    });
  });

  it('rejects malformed payloads on every channel that takes one', async () => {
    for (const [channel, list] of Object.entries(badPayloads)) {
      for (const bad of list) {
        await expect(
          call(channel, good, bad),
          `${channel} ${JSON.stringify(bad)}`,
        ).rejects.toThrow();
      }
    }
    expect(capture.set).not.toHaveBeenCalled();
    expect(keyEnabled.set).not.toHaveBeenCalled();
    expect(win.setOpacity).not.toHaveBeenCalled();
    expect(h.writeText).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
  });

  it('login and register return no refresh token and save it in main', async () => {
    const refreshToken = 'secret-refresh-token-000000000';
    const user = { id: '11111111-1111-4111-8111-111111111111', email: 'o@e.com', displayName: 'O' };
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ accessToken: 'acc', refreshToken, user }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    // The session service picks up fetch when it is created, so register again.
    h.handlers.clear();
    registerIpcHandlers(
      win as never,
      { apiUrl: 'https://api.example.com', livekitUrl: 'wss://lk.example.com' } as never,
      store as never,
      keymap as never,
      settings as never,
      links as never,
      clickThrough as never,
      log as never,
      alwaysOnTop as never,
      capture as never,
      keyEnabled as never,
    );
    try {
      for (const channel of [IPC.login, IPC.register]) {
        store.save.mockClear();
        const result = await call(channel, good, validPayloads[channel]);
        expect(result).toMatchObject({ status: 'ok', accessToken: 'acc', user });
        expect(JSON.stringify(result)).not.toContain(refreshToken);
        expect(store.save).toHaveBeenCalledWith(refreshToken);
      }
      expect(fetchMock.mock.calls.map((c) => (c as unknown as string[])[0])).toEqual([
        'https://api.example.com/auth/login',
        'https://api.example.com/auth/register',
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects any payload on channels that take none', async () => {
    for (const channel of noPayload) {
      await expect(call(channel, good, { extra: 1 }), channel).rejects.toThrow();
    }
  });

  it('rejects wrong senders on every channel', async () => {
    const senders: Record<string, unknown> = {
      'other web contents': { sender: {}, senderFrame: mainFrame },
      iframe: { sender: webContents, senderFrame: { origin: mainFrame.origin } },
      'foreign origin': {
        sender: webContents,
        senderFrame: Object.assign(Object.create(null), { origin: 'https://evil.example' }),
      },
      'no frame': { sender: webContents, senderFrame: null },
    };
    // A foreign origin must fail even if it were the main frame.
    const evilMain = { origin: 'https://evil.example' };
    (webContents as { mainFrame: unknown }).mainFrame = evilMain;
    senders['foreign main frame'] = { sender: webContents, senderFrame: evilMain };
    for (const [label, event] of Object.entries(senders)) {
      for (const channel of h.handlers.keys()) {
        await expect(
          call(channel, event, validPayloads[channel]),
          `${channel} / ${label}`,
        ).rejects.toThrow('Untrusted IPC sender');
      }
    }
    (webContents as { mainFrame: unknown }).mainFrame = mainFrame;
    expect(win.setOpacity).not.toHaveBeenCalled();
    expect(capture.set).not.toHaveBeenCalled();
    expect(keyEnabled.set).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
    expect(h.writeText).not.toHaveBeenCalled();
  });
});

describe('display media request handler', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    h.handlers.clear();
    registerIpcHandlers(
      win as never,
      { apiUrl: '', livekitUrl: '' } as never,
      store as never,
      keymap as never,
      settings as never,
      links as never,
      clickThrough as never,
      log as never,
      alwaysOnTop as never,
      capture as never,
      keyEnabled as never,
    );
  });

  const request = (over: object = {}) => ({
    frame: mainFrame,
    securityOrigin: `${APP_SCHEME}://${APP_HOST}/`,
    videoRequested: true,
    audioRequested: false,
    ...over,
  });

  it('denies when nothing was selected', () => {
    const cb = vi.fn();
    h.display?.(request(), cb);
    expect(cb).toHaveBeenCalledWith(null);
  });

  it('denies a selection that was never listed', async () => {
    await expect(call(IPC.selectCaptureSource, good, 'screen:9:0')).resolves.toBe(false);
    const cb = vi.fn();
    h.display?.(request(), cb);
    expect(cb).toHaveBeenCalledWith(null);
  });

  describe('computer sound without video', () => {
    const audioRequest = (over: object = {}) =>
      request({ videoRequested: false, audioRequested: true, ...over });

    it('grants loopback audio only, once, after it was armed', async () => {
      await expect(call(IPC.armComputerSound, good)).resolves.toBe(true);
      vi.mocked(desktopCapturer.getSources).mockResolvedValueOnce([
        { id: 'screen:1:0', name: 'Screen 1' } as never,
      ]);
      const cb = vi.fn();
      h.display?.(audioRequest(), cb);
      await vi.waitFor(() => expect(cb).toHaveBeenCalled());
      expect(cb).toHaveBeenCalledWith({
        video: { id: 'screen:1:0', name: 'Screen 1' },
        audio: 'loopback',
      });
      const again = vi.fn();
      h.display?.(audioRequest(), again);
      expect(again).toHaveBeenCalledWith(null);
    });

    it('denies without arming', () => {
      const cb = vi.fn();
      h.display?.(audioRequest(), cb);
      expect(cb).toHaveBeenCalledWith(null);
    });

    it('denies after the grant expired', async () => {
      // The selection captures Date.now when registered, so fake the clock first and register again.
      vi.useFakeTimers();
      try {
        h.handlers.clear();
        registerIpcHandlers(
          win as never,
          { apiUrl: '', livekitUrl: '' } as never,
          store as never,
          keymap as never,
          settings as never,
          links as never,
          clickThrough as never,
          log as never,
          alwaysOnTop as never,
          capture as never,
          keyEnabled as never,
        );
        await call(IPC.armComputerSound, good);
        vi.advanceTimersByTime(10_000);
        const cb = vi.fn();
        h.display?.(audioRequest(), cb);
        expect(cb).toHaveBeenCalledWith(null);
      } finally {
        vi.useRealTimers();
      }
    });

    it('denies from another frame', async () => {
      await call(IPC.armComputerSound, good);
      const cb = vi.fn();
      h.display?.(audioRequest({ frame: {} }), cb);
      expect(cb).toHaveBeenCalledWith(null);
    });

    it('denies an untrusted origin', async () => {
      await call(IPC.armComputerSound, good);
      const cb = vi.fn();
      h.display?.(audioRequest({ securityOrigin: 'https://evil.example/' }), cb);
      expect(cb).toHaveBeenCalledWith(null);
    });

    it('rejects a sender that is not the main frame', async () => {
      await expect(
        call(IPC.armComputerSound, { sender: webContents, senderFrame: {} }),
      ).rejects.toThrow();
      const cb = vi.fn();
      h.display?.(audioRequest(), cb);
      expect(cb).toHaveBeenCalledWith(null);
    });
  });
});
