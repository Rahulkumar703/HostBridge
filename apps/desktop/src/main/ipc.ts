import {
  app,
  clipboard,
  desktopCapturer,
  ipcMain,
  session,
  type BrowserWindow,
  type IpcMainInvokeEvent,
} from 'electron';
import {
  APP_NAME,
  captureSourceIdSchema,
  contentProtectionPayloadSchema,
  copyTextSchema,
  IPC,
  noPayloadSchema,
  opacityPayloadSchema,
  windowControlSchema,
  clickThroughPayloadSchema,
  refreshTokenPayloadSchema,
  setShortcutPayloadSchema,
  type Schema,
} from '@hostbridge/shared';
import type { AppLinkService } from './app-links';
import type { ClickThrough } from './click-through';
import type { RuntimeConfig } from './config';
import type { KeymapService } from './keymap-service';
import type { SecureStore } from './secure-store';
import type { WindowSettingsSink } from './window-settings-store';
import { createCaptureSelection } from './capture-selection';
import { getDevUrl, isTrustedSender, isTrustedUrl } from './trust';

/**
 * Registers one IPC channel. Every call is checked: the sender must be the main frame of the
 * app window with a trusted origin, and the payload must pass its schema (SEC-02).
 */
function handle<I, O>(
  win: BrowserWindow,
  channel: string,
  inputSchema: Schema<I>,
  fn: (input: I) => O | Promise<O>,
): void {
  ipcMain.handle(channel, async (event: IpcMainInvokeEvent, payload: unknown) => {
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
function registerCapture(win: BrowserWindow): void {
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
    return sources;
  });

  handle(win, IPC.selectCaptureSource, captureSourceIdSchema, (id) => selection.select(id));

  // Grants only the stored one-time selection, video only. Anything else is denied.
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const picked = selection.take();
    const fromMainFrame = request.frame === win.webContents.mainFrame;
    if (
      !picked ||
      !fromMainFrame ||
      !isTrustedUrl(request.securityOrigin, getDevUrl(app.isPackaged))
    ) {
      callback(null);
      return;
    }
    callback({ video: { id: picked.id, name: picked.name } });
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
): void {
  handle(win, IPC.getAppInfo, noPayloadSchema, () => ({
    name: APP_NAME,
    version: app.getVersion(),
    platform: process.platform,
    contentProtection: win.isContentProtected(),
    opacity: win.getOpacity(),
    clickThrough: clickThrough.get(),
  }));

  handle(win, IPC.setContentProtection, contentProtectionPayloadSchema, (enabled) => {
    win.setContentProtection(enabled);
    return win.isContentProtected();
  });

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
  handle(win, IPC.getWindowState, noPayloadSchema, () => ({ maximized: win.isMaximized() }));
  const sendWindowState = (): void => {
    if (!win.isDestroyed()) win.webContents.send(IPC.windowState, { maximized: win.isMaximized() });
  };
  win.on('maximize', sendWindowState);
  win.on('unmaximize', sendWindowState);

  handle(win, IPC.takePendingLink, noPayloadSchema, () => appLinks.takePending());

  // Click-through (D-29). Turning it on is refused unless its key works; the answer is the state now.
  handle(win, IPC.setClickThrough, clickThroughPayloadSchema, (on) => clickThrough.set(on));

  handle(win, IPC.getConfig, noPayloadSchema, () => ({
    apiUrl: config.apiUrl,
    livekitUrl: config.livekitUrl,
  }));

  registerCapture(win);
  handle(win, IPC.copyText, copyTextSchema, (text) => clipboard.writeText(text));

  handle(win, IPC.getKeymap, noPayloadSchema, () => keymap.get());
  handle(win, IPC.setShortcut, setShortcutPayloadSchema, ({ action, accelerator }) =>
    keymap.set(action, accelerator),
  );

  handle(win, IPC.saveRefreshToken, refreshTokenPayloadSchema, (token) => store.save(token));
  handle(win, IPC.loadRefreshToken, noPayloadSchema, () => store.load());
  handle(win, IPC.clearRefreshToken, noPayloadSchema, () => store.clear());
}
