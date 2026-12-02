import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';
import { APP_HOST, APP_SCHEME, DEFAULT_SETTINGS } from '@hostbridge/shared';
import { getDevUrl } from './trust';

export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 960,
    height: 640,
    minWidth: 640,
    minHeight: 420,
    show: false, // shown only after capture exclusion is applied
    skipTaskbar: true, // not in the taskbar (FR-07)
    title: 'HostBridge',
    backgroundColor: '#020617',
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

  // Capture exclusion is on by default (D-04). Applied before the window is first shown.
  win.setContentProtection(DEFAULT_SETTINGS.contentProtection);
  win.once('ready-to-show', () => win.show());

  const devUrl = getDevUrl(app.isPackaged);
  void win.loadURL(devUrl ?? `${APP_SCHEME}://${APP_HOST}/`);
  return win;
}
