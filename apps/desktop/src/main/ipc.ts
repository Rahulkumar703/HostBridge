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
  refreshTokenPayloadSchema,
  setShortcutPayloadSchema,
  type Schema,
} from '@hostbridge/shared';
import type { AppLinkService } from './app-links';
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

/** Capture source listing, one-time selection, and the display-media grant (SEC-04). */
function registerCapture(win: BrowserWindow): void {
  const selection = createCaptureSelection();

  handle(win, IPC.listCaptureSources, noPayloadSchema, async () => {
    const own = win.getMediaSourceId();
    const found = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: THUMBNAIL_SIZE,
    });
    const sources = found
      .filter((s) => s.id !== own && !s.thumbnail.isEmpty())
      .slice(0, 100) // the bridge schema allows at most 100 sources
      .map((s) => ({
        id: s.id,
        name: s.name.slice(0, 500), // window titles can be set by web pages; keep within the schema
        kind: s.id.startsWith('screen:') ? ('screen' as const) : ('window' as const),
        thumbnail: s.thumbnail.toDataURL(),
      }));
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
): void {
  handle(win, IPC.getAppInfo, noPayloadSchema, () => ({
    name: APP_NAME,
    version: app.getVersion(),
    platform: process.platform,
    contentProtection: win.isContentProtected(),
    opacity: win.getOpacity(),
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
