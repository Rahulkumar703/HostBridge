import { app, type BrowserWindow } from 'electron';
import { registerAppProtocol, registerAppScheme } from './app-protocol';
import { registerIpcHandlers } from './ipc';
import { applySecurity } from './security';
import { createMainWindow, loadMainWindow } from './window';

// Must happen before the app is ready.
registerAppScheme();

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
    applySecurity();
    mainWindow = createMainWindow();
    registerIpcHandlers(mainWindow); // before the UI loads, so its first call has a handler
    loadMainWindow(mainWindow);
  });

  // Closing the window ends the app (FR-09). There is no tray icon (D-06).
  app.on('window-all-closed', () => app.quit());
}
