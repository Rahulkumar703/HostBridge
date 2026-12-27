import {
  app,
  clipboard,
  desktopCapturer,
  ipcMain,
  session,
  shell,
  type BrowserWindow,
  type IpcMainInvokeEvent,
} from 'electron';
import {
  APP_NAME,
  captureSourceIdSchema,
  contentProtectionPayloadSchema,
  copySubtitleTextSchema,
  copyTextSchema,
  externalLinkIdSchema,
  IPC,
  logEntrySchema,
  noPayloadSchema,
  opacityPayloadSchema,
  windowControlSchema,
  clickThroughPayloadSchema,
  alwaysOnTopPayloadSchema,
  loginPayloadSchema,
  registerPayloadSchema,
  setKeyEnabledPayloadSchema,
  setShortcutPayloadSchema,
  type Schema,
  type WindowState,
} from '@hostbridge/shared';
import type { CaptureVisibility } from './capture-visibility';
import type { KeyEnabledService } from './key-enabled-service';
import { dirname } from 'node:path';
import type { AppLinkService } from './app-links';
import type { AlwaysOnTop } from './always-on-top';
import type { ClickThrough } from './click-through';
import type { RuntimeConfig } from './config';
import type { KeymapService } from './keymap-service';
import type { SecureStore } from './secure-store';
import type { HistoryAccount } from './history/ipc';
import type { WindowSettingsSink } from './window-settings-store';
import { externalLinkUrl } from './external-links';
import { createCaptureSelection } from './capture-selection';
import { createSessionRefresher } from './session-refresher';
import type { Logger } from './logger';
import { getDevUrl, isTrustedSender, isTrustedUrl } from './trust';

/**
 * Registers one IPC channel. Every call is checked: the sender must be the main frame of the
 * app window with a trusted origin, and the payload must pass its schema (SEC-02).
 */
export function handle<I, O>(
  win: BrowserWindow,
  channel: string,
  inputSchema: Schema<I>,
  fn: (input: I) => O | Promise<O>,
  /** `win.webContents.ipc` for a window that comes and goes: its handlers go with it. */
  registry: Pick<Electron.IpcMain, 'handle'> = ipcMain,
): void {
  registry.handle(channel, async (event: IpcMainInvokeEvent, payload: unknown) => {
    const frame = event.senderFrame;
    const trusted = isTrustedSender(
      {
        sameWebContents: event.sender === win.webContents,
        isMainFrame: frame !== null && frame === win.webContents.mainFrame,
        origin: frame ? frame.origin : null,
      },
      getDevUrl(app.isPackaged),
    );
    if (!trusted) throw new Error('Untrusted IPC sender');
    return fn(inputSchema.parse(payload));
  });
}

const THUMBNAIL_SIZE = { width: 320, height: 180 };
/** How long a listing waits for window previews before answering with what it has (ms). */
const PREVIEW_WAIT_MS = 1200;
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Window previews by source id, kept between listings. */
const previews = new Map<string, string>();
let previewsLoading: Promise<void> | null = null;
let previewsLoadedAt = 0;
/** Cached previews older than this are loaded again (ms). */
const PREVIEW_MAX_AGE_MS = 15_000;
/** Pictures of other windows are not kept longer than this after the last listing (ms). */
const PREVIEW_KEEP_MS = 60_000;
let previewsClearTimer: ReturnType<typeof setTimeout> | undefined;

/** Forgets every window picture shortly after the picker was last used (privacy). */
function schedulePreviewClear(): void {
  clearTimeout(previewsClearTimer);
  previewsClearTimer = setTimeout(() => {
    previews.clear();
    previewsLoadedAt = 0;
  }, PREVIEW_KEEP_MS);
  previewsClearTimer.unref?.(); // never keeps the app alive
}

/** Loads window previews (one load at a time). Slow when a window is hidden from capture. */
function loadWindowPreviews(): Promise<void> {
  previewsLoading ??= desktopCapturer
    .getSources({ types: ['window'], thumbnailSize: THUMBNAIL_SIZE })
    .then((list) => {
      for (const s of list) if (!s.thumbnail.isEmpty()) previews.set(s.id, s.thumbnail.toDataURL());
      previewsLoadedAt = Date.now();
      schedulePreviewClear();
    })
    .catch(() => undefined) // no previews this time; the windows are still listed
    .finally(() => {
      previewsLoading = null;
    });
  return previewsLoading;
}
/** A transparent 1 x 1 picture, for a window that has no preview. */
const BLANK_THUMBNAIL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/** Capture source listing, one-time selection, and the display-media grant (SEC-04). */
function registerCapture(win: BrowserWindow, log: Logger): void {
  const selection = createCaptureSelection();

  handle(win, IPC.listCaptureSources, noPayloadSchema, async () => {
    const own = win.getMediaSourceId();
    // Screens with previews, and windows WITHOUT previews: both answer in well under a second.
    const [screens, windowList] = await Promise.all([
      desktopCapturer.getSources({ types: ['screen'], thumbnailSize: THUMBNAIL_SIZE }),
      desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } }),
    ]);
    const windows = windowList.filter((s) => s.id !== own && s.name !== APP_NAME);
    for (const id of [...previews.keys()]) {
      if (!windows.some((s) => s.id === id)) previews.delete(id); // the window is gone
    }
    // Window previews can take 5 seconds or more (a window hidden from capture, such as a second
    // HostBridge, stalls the preview step). Give them a short time, then answer with what is
    // cached; they keep loading in the background and show on the next listing. They are only
    // loaded again when one is missing or the cache is old.
    const needPreviews =
      windows.some((s) => !previews.has(s.id)) ||
      Date.now() - previewsLoadedAt > PREVIEW_MAX_AGE_MS;
    if (needPreviews) await Promise.race([loadWindowPreviews(), delay(PREVIEW_WAIT_MS)]);

    const sources = [
      ...screens.map((s) => ({
        id: s.id,
        name: s.name.slice(0, 500),
        kind: 'screen' as const,
        thumbnail: s.thumbnail.isEmpty() ? BLANK_THUMBNAIL : s.thumbnail.toDataURL(),
      })),
      ...windows.map((s) => ({
        id: s.id,
        name: s.name.slice(0, 500), // window titles can be set by web pages; keep within the schema
        kind: 'window' as const,
        thumbnail: previews.get(s.id) ?? BLANK_THUMBNAIL,
      })),
    ].slice(0, 100); // the bridge schema allows at most 100 sources
    schedulePreviewClear();
    selection.setListed(sources);
    log.debug('capture', 'sources listed', {
      screens: screens.length,
      windows: windows.length,
      windowPreviews: windows.filter((s) => previews.has(s.id)).length,
    });
    return sources;
  });

  handle(win, IPC.selectCaptureSource, captureSourceIdSchema, (id) => {
    const ok = selection.select(id);
    log.debug('capture', 'source selected', { kind: id.split(':')[0] ?? '', accepted: ok });
    return ok;
  });

  // Click-initiated, one-time grant for computer sound without a screen share.
  handle(win, IPC.armComputerSound, noPayloadSchema, () => {
    selection.armAudioOnly();
    log.debug('capture', 'computer sound armed');
    return true;
  });

  // Grants only the stored one-time selection. Computer sound (Windows loopback) is added only
  // when the page asked for audio; the page's choice comes from the picker's sound switch.
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const picked = selection.take();
    const fromMainFrame = request.frame === win.webContents.mainFrame;
    const trustedOrigin = isTrustedUrl(request.securityOrigin, getDevUrl(app.isPackaged));
    // A picked video selection always wins; audio-only is used only when none was picked.
    if (!picked && fromMainFrame && trustedOrigin && selection.takeAudioOnly()) {
      // Chromium rejects a request that asked for video but got none, so the primary screen is
      // granted next to the sound; the page stops that video track at once (it is never shown,
      // sent or recorded).
      desktopCapturer
        .getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
        .then((screens) => {
          const screen = screens[0];
          if (!screen) {
            log.warn('capture', 'computer sound denied', { reason: 'no screen' });
            callback(null);
            return;
          }
          log.info('capture', 'computer sound granted');
          callback({ video: { id: screen.id, name: screen.name }, audio: 'loopback' });
        })
        .catch(() => callback(null));
      return;
    }
    if (!picked || !fromMainFrame || !trustedOrigin) {
      log.warn('capture', 'display media denied', {
        reason: !picked
          ? 'no fresh selection'
          : !fromMainFrame
            ? 'not main frame'
            : 'untrusted origin',
      });
      callback(null);
      return;
    }
    log.info('capture', 'display media granted', {
      kind: picked.id.split(':')[0] ?? '',
      video: request.videoRequested,
      audioRequested: request.audioRequested,
    });
    callback({
      video: { id: picked.id, name: picked.name },
      ...(request.audioRequested ? { audio: 'loopback' as const } : {}),
    });
  });
}

export function registerIpcHandlers(
  win: BrowserWindow,
  config: RuntimeConfig,
  store: SecureStore,
  keymap: KeymapService,
  windowSettings: WindowSettingsSink,
  appLinks: AppLinkService,
  clickThrough: ClickThrough,
  log: Logger,
  alwaysOnTop: AlwaysOnTop,
  captureVisibility: CaptureVisibility,
  keyEnabled: KeyEnabledService,
  history?: HistoryAccount,
): void {
  handle(win, IPC.getAppInfo, noPayloadSchema, () => ({
    name: APP_NAME,
    version: app.getVersion(),
    platform: process.platform,
    contentProtection: captureVisibility.get(),
    opacity: win.getOpacity(),
    clickThrough: clickThrough.get(),
  }));

  handle(win, IPC.setContentProtection, contentProtectionPayloadSchema, (enabled) =>
    captureVisibility.set(enabled),
  );

  handle(win, IPC.setOpacity, opacityPayloadSchema, (opacity) => {
    win.setOpacity(opacity);
    windowSettings.saveOpacity(opacity); // saved shortly after the slider stops moving
    return win.getOpacity();
  });

  // The window has no system frame; its own title bar asks for these (D-24).
  handle(win, IPC.windowControl, windowControlSchema, (action) => {
    if (action === 'minimize') win.minimize();
    else if (action === 'close')
      win.close(); // closing the window ends the app (FR-09)
    else if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  const windowState = (): WindowState => ({
    maximized: win.isMaximized(),
    captureHidden: captureVisibility.get(),
  });
  handle(win, IPC.getWindowState, noPayloadSchema, windowState);
  const sendWindowState = (): void => {
    if (!win.isDestroyed()) win.webContents.send(IPC.windowState, windowState());
  };
  win.on('maximize', sendWindowState);
  win.on('unmaximize', sendWindowState);
  captureVisibility.subscribe(sendWindowState); // the key and Settings both end up here

  handle(win, IPC.takePendingLink, noPayloadSchema, () => appLinks.takePending());

  // Always on top (on by default, saved). Applies to the real window at once.
  handle(win, IPC.getAlwaysOnTop, noPayloadSchema, () => alwaysOnTop.get());
  handle(win, IPC.setAlwaysOnTop, alwaysOnTopPayloadSchema, (on) => alwaysOnTop.set(on));

  // Click-through (D-29). Turning it on is refused unless its key works; the answer is the state now.
  handle(win, IPC.setClickThrough, clickThroughPayloadSchema, (on) => clickThrough.set(on));

  handle(win, IPC.getConfig, noPayloadSchema, () => ({
    apiUrl: config.apiUrl,
    livekitUrl: config.livekitUrl,
  }));

  registerCapture(win, log);
  // Lines from the page go to the same log file (the schema limits their size and shape).
  handle(win, IPC.log, logEntrySchema, (entry) => log.write('ui', entry));
  // Opens the log folder (a fixed path inside the app's own data folder; nothing from the page).
  handle(win, IPC.openLogs, noPayloadSchema, async () => {
    const failed = await shell.openPath(dirname(log.file));
    if (failed) log.warn('app', 'could not open the log folder', { error: failed.slice(0, 200) });
    return failed === '';
  });
  // Opens a help page from a fixed list by id (https only; the page never supplies an address).
  handle(win, IPC.openExternalLink, externalLinkIdSchema, async (id) => {
    const url = externalLinkUrl(id);
    if (url) await shell.openExternal(url);
  });
  handle(win, IPC.copyText, copyTextSchema, (text) => clipboard.writeText(text));
  handle(win, IPC.copySubtitleText, copySubtitleTextSchema, (text) => clipboard.writeText(text));

  handle(win, IPC.getKeymap, noPayloadSchema, () => keymap.get());
  handle(win, IPC.setShortcut, setShortcutPayloadSchema, ({ action, accelerator }) =>
    keymap.set(action, accelerator),
  );

  handle(win, IPC.getKeyEnabled, noPayloadSchema, () => keyEnabled.get());
  handle(win, IPC.setKeyEnabled, setKeyEnabledPayloadSchema, ({ action, enabled }) =>
    keyEnabled.set(action, enabled),
  );

  const refresher = createSessionRefresher(config.apiUrl, store);
  const knowUser = <T extends { status: string; user?: { id: string } }>(result: T): T => {
    if (result.status === 'ok' && result.user) history?.setAccount(result.user.id);
    return result;
  };
  handle(win, IPC.login, loginPayloadSchema, async (body) =>
    knowUser(await refresher.signIn('/auth/login', body)),
  );
  handle(win, IPC.register, registerPayloadSchema, async (body) =>
    knowUser(await refresher.signIn('/auth/register', body)),
  );
  handle(win, IPC.refreshSession, noPayloadSchema, async () => knowUser(await refresher.refresh()));
  handle(win, IPC.clearRefreshToken, noPayloadSchema, async () => {
    await history?.signedOut(); // this account's saved history goes with the sign-out
    await refresher.signOut();
  });
}
