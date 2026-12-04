import { join } from 'node:path';
import {
  app,
  globalShortcut,
  Menu,
  powerMonitor,
  safeStorage,
  screen,
  type BrowserWindow,
} from 'electron';
import { createAppLinkService, type AppLinkService } from './app-links';
import { APP_LINK_SCHEME, IPC } from '@hostbridge/shared';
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
import { createClickThrough, type ClickThrough } from './click-through';
import { isWindowKeyAction, registerWindowKeys, type WindowKeys } from './window-keys';

// Must happen before the app is ready.
registerAppScheme();

// Where the API and LiveKit are (build-time values; local services by default).
const config = loadRuntimeConfig({
  MAIN_VITE_API_URL: import.meta.env.MAIN_VITE_API_URL,
  MAIN_VITE_LIVEKIT_URL: import.meta.env.MAIN_VITE_LIVEKIT_URL,
});

// Keep the data folder (sign-in, key map, window settings) exactly where earlier versions put it,
// whatever the installed package is called (D-31). A launch with its own profile folder (tests) keeps it.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', join(app.getPath('appData'), '@hostbridge', 'desktop'));
}

// Single instance (FR-07): a second launch focuses the existing window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let mainWindow: BrowserWindow | null = null;
  let appLinks: AppLinkService | null = null;
  let clickThrough: ClickThrough | null = null;
  /** Command lines of a second start that arrived before the app was ready. */
  const earlyCommandLines: string[][] = [];

  app.on('second-instance', (_event, commandLine) => {
    // A hostbridge:// link only fills in the join screen. Before the app is ready it waits.
    if (appLinks) appLinks.handleArgv(commandLine);
    else earlyCommandLines.push(commandLine);
    clickThrough?.set(false); // starting the app again always gives the window back its clicks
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
    const windowSettings = createWindowSettingsSink(settingsFile);
    mainWindow = createMainWindow(await loadOpacity(settingsFile));
    // Hide/show key (D-03). Start Menu launch also brings the window back (single instance).
    const toggle = registerToggleShortcut(mainWindow, globalShortcut, initialKeymap.toggleWindow);
    app.on('will-quit', toggle.unregister);
    // Click-through (D-29): off at every start; can only be switched on while its key works.
    let registeredKeys: WindowKeys | null = null;
    const clickThroughControl = createClickThrough(mainWindow, {
      canEnable: () => registeredKeys?.isBound('toggleClickThrough') ?? false,
      onChange: (on) => win.webContents.send(IPC.clickThroughChanged, on),
    });
    clickThrough = clickThroughControl;
    // Move and resize keys (D-21), global like the toggle.
    const windowKeys = registerWindowKeys(
      mainWindow,
      globalShortcut,
      (bounds) => screen.getDisplayMatching(bounds).workArea,
      initialKeymap,
      (opacity) => {
        windowSettings.saveOpacity(opacity);
        win.webContents.send(IPC.opacityChanged, opacity); // the Settings slider follows
      },
      () => clickThroughControl.toggle(),
    );
    registeredKeys = windowKeys;
    app.on('will-quit', windowKeys.unregister);
    // After sleep or a screen lock Windows may have dropped global keys: register them again.
    // If the hide/show key cannot come back while the window is hidden, show the window (FR-10).
    const refreshShortcuts = (): void => {
      const toggleOk = toggle.reregister();
      windowKeys.reregister();
      // Without its key, click-through could not be turned off: switch it off.
      if (!windowKeys.isBound('toggleClickThrough')) clickThroughControl.set(false);
      if (!toggleOk && mainWindow && !mainWindow.isVisible()) mainWindow.show();
    };
    powerMonitor.on('resume', refreshShortcuts);
    powerMonitor.on('unlock-screen', refreshShortcuts);
    // hostbridge://join/<code> links (D-10). Registered only in the installed app, so a dev run
    // never takes over the link from the real one.
    // The "--" in front of the link tells Chromium that nothing after it is a switch, so a crafted link
    // with a quote and a switch in it (checked by experiment, 2026-12-05) cannot add switches to the
    // launch. A test or dev launch with its own profile folder never takes the link over.
    if (app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) {
      app.setAsDefaultProtocolClient(APP_LINK_SCHEME, process.execPath, ['--']);
    }
    const win = mainWindow;
    appLinks = createAppLinkService((code) => win.webContents.send(IPC.joinLink, code));
    appLinks.handleArgv(process.argv); // the link that started the app, if any
    for (const commandLine of earlyCommandLines) appLinks.handleArgv(commandLine);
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
      windowSettings,
      appLinks,
      clickThroughControl,
    ); // before the UI loads, so its first call has a handler
    loadMainWindow(mainWindow);
  });

  // Closing the window ends the app (FR-09). There is no tray icon (D-06).
  app.on('window-all-closed', () => app.quit());
}
