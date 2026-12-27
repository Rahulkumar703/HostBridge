import { join } from 'node:path';
import { app, BrowserWindow, Menu, type BrowserWindowConstructorOptions } from 'electron';
import { APP_HOST, APP_SCHEME } from '@hostbridge/shared';
import { buildEditMenuTemplate } from '../context-menu';
import { getDevUrl } from '../trust';
import type { Rect } from '../window-placement';

/** A page of the app, from the dev server or the app's own protocol. */
export function appPageUrl(page: string): string {
  return new URL(page, getDevUrl(app.isPackaged) ?? `${APP_SCHEME}://${APP_HOST}/`).toString();
}

/** Not in the taskbar or Alt+Tab, like the main window (D-23). Shown by whoever made it. */
const common = (bounds: Rect): BrowserWindowConstructorOptions => ({
  ...bounds,
  show: false,
  frame: false,
  type: 'toolbar',
  skipTaskbar: true,
  alwaysOnTop: true,
  minimizable: false,
  fullscreenable: true,
});
const webPreferences = {
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  backgroundThrottling: false,
};

/** The browser's own window: its page draws the bar, and the website lies over the rest. */
export function createFloatBrowserWindow(bounds: Rect): BrowserWindow {
  const float = new BrowserWindow({
    ...common(bounds),
    minWidth: 420,
    minHeight: 280,
    title: 'HostBridge browser',
    backgroundColor: '#000000',
    webPreferences: {
      ...webPreferences,
      preload: join(__dirname, '../preload/float.js'),
      devTools: !app.isPackaged,
    },
  });
  float.webContents.on('context-menu', (_event, params) => {
    const template = buildEditMenuTemplate(params);
    if (template) Menu.buildFromTemplate(template).popup({ window: float });
  });
  return float;
}

/** Only the subtitles are painted. It never takes the keyboard from the app below. */
export function createFloatCaptionsWindow(bounds: Rect): BrowserWindow {
  const float = new BrowserWindow({
    ...common(bounds),
    title: 'HostBridge captions',
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false, // Electron: a transparent window may stop working when it is resizable
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    webPreferences: { ...webPreferences, devTools: false },
  });
  void float.loadURL(appPageUrl('captions.html?window')).catch(() => undefined);
  return float;
}
