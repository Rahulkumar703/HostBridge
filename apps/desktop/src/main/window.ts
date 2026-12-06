import { join } from 'node:path';
import { app, BrowserWindow, Menu } from 'electron';
import { APP_HOST, APP_SCHEME, DEFAULT_SETTINGS } from '@hostbridge/shared';
import { buildEditMenuTemplate } from './context-menu';
import { getDevUrl } from './trust';

export function createMainWindow(
  opacity = 1,
  alwaysOnTop = true,
  captureHidden: boolean = DEFAULT_SETTINGS.contentProtection,
): BrowserWindow {
  const win = new BrowserWindow({
    width: 960,
    height: 676, // 640 of content below the 36 px title bar
    minWidth: 640,
    minHeight: 420,
    show: false, // shown only after capture exclusion is applied
    skipTaskbar: true, // not in the taskbar (FR-07)
    frame: false, // no system title bar: the app draws its own (D-24)
    type: 'toolbar', // Windows tool window: also never listed in Alt+Tab (decision D-23)
    alwaysOnTop, // above other windows: on by default, the user can turn it off in Settings
    title: 'HostBridge',
    // No window icon on purpose: Task Manager shows the window's icon, so the window uses the
    // exe's own (Task Manager) icon. The app picture is for the installer and Start Menu shortcut.
    backgroundColor: '#000000', // matches --color-bg, so there is no flash before the UI loads
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false, // audio must keep running while hidden (NFR-05)
      devTools: !app.isPackaged,
    },
  });

  win.removeMenu(); // no File / Edit / View / Window menu bar

  // Right-click: Cut / Copy / Paste in text fields (there is no Edit menu any more).
  win.webContents.on('context-menu', (_event, params) => {
    const template = buildEditMenuTemplate(params);
    if (template) Menu.buildFromTemplate(template).popup({ window: win });
  });

  // Capture exclusion: the saved choice (on by default, D-04). Applied before the window is first shown.
  win.setContentProtection(captureHidden);
  win.setOpacity(opacity);
  win.once('ready-to-show', () => win.show());
  return win;
}

/** Loads the UI. Call after the IPC handlers are registered, so the first request has a handler. */
export function loadMainWindow(win: BrowserWindow): void {
  const devUrl = getDevUrl(app.isPackaged);
  void win.loadURL(devUrl ?? `${APP_SCHEME}://${APP_HOST}/`);
}
