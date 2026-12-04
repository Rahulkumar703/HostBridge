import { join } from 'node:path';
import { app, globalShortcut, Menu, safeStorage, screen, type BrowserWindow } from 'electron';
import { registerAppProtocol, registerAppScheme } from './app-protocol';
import { loadRuntimeConfig } from './config';
import { registerIpcHandlers } from './ipc';
import { createKeymapService } from './keymap-service';
import { loadKeymap, saveKeymap } from './keymap-store';
import { createSecureStore } from './secure-store';
import { createWindowSettingsSink, loadOpacity } from './window-settings-store';
import { applySecurity } from './security';
import { registerToggleShortcut } from './shortcuts';
import { createMainWindow, loadMainWindow } from './window';
import { isWindowKeyAction, registerWindowKeys } from './window-keys';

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

  void app.whenReady().then(async () => {
    const keymapFile = join(app.getPath('userData'), 'keymap.json');
    const initialKeymap = await loadKeymap(keymapFile);
    Menu.setApplicationMenu(null); // no menu bar at all
    registerAppProtocol();
    applySecurity(config);
    const settingsFile = join(app.getPath('userData'), 'window-settings.json');
    mainWindow = createMainWindow(await loadOpacity(settingsFile));
    // Hide/show key (D-03). Start Menu launch also brings the window back (single instance).
    const toggle = registerToggleShortcut(mainWindow, globalShortcut, initialKeymap.toggleWindow);
    app.on('will-quit', toggle.unregister);
    // Move and resize keys (D-21), global like the toggle.
    const windowKeys = registerWindowKeys(
      mainWindow,
      globalShortcut,
      (bounds) => screen.getDisplayMatching(bounds).workArea,
      initialKeymap,
    );
    app.on('will-quit', windowKeys.unregister);
    const keymap = createKeymapService(initialKeymap, {
      rebindGlobal: (action, accelerator) =>
        isWindowKeyAction(action)
          ? windowKeys.rebind(action, accelerator)
          : toggle.rebind(accelerator),
      persist: (map) => saveKeymap(keymapFile, map),
    });
    registerIpcHandlers(
      mainWindow,
      config,
      createSecureStore(join(app.getPath('userData'), 'session.bin'), safeStorage),
      keymap,
      createWindowSettingsSink(settingsFile),
    ); // before the UI loads, so its first call has a handler
    loadMainWindow(mainWindow);
  });

  // Closing the window ends the app (FR-09). There is no tray icon (D-06).
  app.on('window-all-closed', () => app.quit());
}
