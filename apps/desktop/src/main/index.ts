import { join } from 'node:path';
import { app, globalShortcut, safeStorage, type BrowserWindow } from 'electron';
import { registerAppProtocol, registerAppScheme } from './app-protocol';
import { loadRuntimeConfig } from './config';
import { registerIpcHandlers } from './ipc';
import { createSecureStore } from './secure-store';
import { applySecurity } from './security';
import { registerToggleShortcut } from './shortcuts';
import { createMainWindow, loadMainWindow } from './window';

// Must happen before the app is ready.
registerAppScheme();

// Where the API and LiveKit are (build-time values; local services by default).
const config = loadRuntimeConfig({
  MAIN_VITE_API_URL: import.meta.env.MAIN_VITE_API_URL,
  MAIN_VITE_LIVEKIT_URL: import.meta.env.MAIN_VITE_LIVEKIT_URL,
});

// Single instance (FR-07): a second launch focuses the existing window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let mainWindow: BrowserWindow | null = null;

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  void app.whenReady().then(() => {
    registerAppProtocol();
    applySecurity(config);
    mainWindow = createMainWindow();
    registerIpcHandlers(
      mainWindow,
      config,
      createSecureStore(join(app.getPath('userData'), 'session.bin'), safeStorage),
    ); // before the UI loads, so its first call has a handler
    loadMainWindow(mainWindow);
    // Hide/show key (D-03). Start Menu launch also brings the window back (single instance).
    const toggle = registerToggleShortcut(mainWindow, globalShortcut);
    app.on('will-quit', toggle.unregister);
  });

  // Closing the window ends the app (FR-09). There is no tray icon (D-06).
  app.on('window-all-closed', () => app.quit());
}
