import { join } from 'node:path';
import {
  app,
  crashReporter,
  dialog,
  globalShortcut,
  Menu,
  powerMonitor,
  safeStorage,
  screen,
  type BrowserWindow,
} from 'electron';
import { createAppLinkService, type AppLinkService } from './app-links';
import { APP_LINK_SCHEME, FLOAT_IPC, IPC } from '@hostbridge/shared';
import { registerAppProtocol, registerAppScheme } from './app-protocol';
import { loadRuntimeConfig } from './config';
import { ENVIRONMENT_FILE_NAME, loadEnvironmentStoreSync } from './environment-store';
import { sessionFileName } from './environments';
import { registerEnvironmentIpc } from './environment-ipc';
import { registerIpcHandlers } from './ipc';
import { registerAlertIpc } from './alert-ipc';
import { createAlertPrefsService } from './alert-prefs';
import { registerSubtitleIpc } from './subtitles/ipc';
import { createHistoryService, historyDir, registerHistoryIpc } from './history/ipc';
import { createKeymapService } from './keymap-service';
import { loadKeymap, saveKeymap } from './keymap-store';
import { createLogger } from './logger';
import { createSecureStore } from './secure-store';
import {
  createWindowSettingsSink,
  loadAlertPrefs,
  loadAlwaysOnTop,
  loadBrowserPrefs,
  loadFloatPlaces,
  loadFloatPrefs,
  loadCaptureHidden,
  loadKeyEnabled,
  loadOpacity,
  saveKeyEnabled,
} from './window-settings-store';
import { createBrowserMode } from './browser/mode';
import { createFloats, type Floats } from './floats/floats';
import { registerFloatIpc } from './floats/ipc';
import { createFloatBrowserWindow, createFloatCaptionsWindow } from './floats/windows';
import { createCaptureVisibility } from './capture-visibility';
import { createKeyEnabledService } from './key-enabled-service';
import { applySecurity } from './security';
import { registerToggleShortcut } from './shortcuts';
import { createAlwaysOnTop } from './always-on-top';
import { createWindowStack } from './window-stack';
import { createSnipGuard } from './snip-guard';
import { createFocusStamp, STAMP_BEFORE_BLUR_MS } from './focus-stamp';
import { createCrashRecovery } from './crash-recovery';
import { createMainWindow, loadMainWindow } from './window';
import { floorOpacity, reclampToDisplay, retryOnce } from './window-recovery';
import { keepReachable, type Rect } from './window-placement';
import { createClickThrough, type ClickThrough } from './click-through';
import { autoUpdater } from 'electron-updater';
import { createUpdater, type UpdateDriver } from './updater';
import { registerUpdateIpc } from './updater-ipc';
import { isWindowKeyAction, registerWindowKeys, type WindowKeys } from './window-keys';

/** Wait before the second try to register the global keys after resume or unlock (ms). */
const SHORTCUT_RETRY_MS = 2000;
/** Wait after the window loses focus before it goes back on top (ms). */
const ALWAYS_ON_TOP_REASSERT_MS = 200;

// Must happen before the app is ready.
registerAppScheme();

// Keep the data folder (sign-in, key map, window settings) exactly where earlier versions put it,
// whatever the installed package is called (D-31). A launch with its own profile folder (tests) keeps it.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', join(app.getPath('appData'), '@hostbridge', 'desktop'));
}

// Where the API and LiveKit are: build-time values for all environments, and the user's saved choice
// by id (applies at start, ADR-0020). Needs the data folder, so it comes after the path above.
const environmentFile = join(app.getPath('userData'), ENVIRONMENT_FILE_NAME);
const environmentStore = loadEnvironmentStoreSync(environmentFile);
const config = loadRuntimeConfig(
  {
    MODE: import.meta.env.MODE,
    MAIN_VITE_API_URL: import.meta.env.MAIN_VITE_API_URL,
    MAIN_VITE_LIVEKIT_URL: import.meta.env.MAIN_VITE_LIVEKIT_URL,
  },
  {
    environments: __HOSTBRIDGE_ENVIRONMENTS__,
    servers: environmentStore.servers,
    selectedId: environmentStore.selectedId,
  },
);

// Native crashes of any Electron process are saved as small dump files next to the log file
// (userData/logs/crashes). They are never uploaded: to report one, send the files
// (Settings > About > Open logs folder). Must run before the app is ready.
app.setPath('crashDumps', join(app.getPath('userData'), 'logs', 'crashes'));
crashReporter.start({ uploadToServer: false, compress: true });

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
    const log = createLogger(
      join(app.getPath('userData'), 'logs'),
      // Packaged builds log at info by default; HOSTBRIDGE_LOG_LEVEL=debug turns debug on.
      process.env['HOSTBRIDGE_LOG_LEVEL'] === 'debug' || !app.isPackaged ? 'debug' : 'info',
    );
    log.info('app', 'starting', {
      version: app.getVersion(),
      env: config.env,
      packaged: app.isPackaged,
      electron: process.versions.electron ?? '',
      os: process.getSystemVersion(),
      apiUrl: config.apiUrl,
      livekitUrl: config.livekitUrl,
      server: config.selection.serverId === 'builtin' ? 'builtin' : 'saved',
      logFile: log.file,
    });
    process.on('uncaughtException', (error) =>
      log.error('app', 'uncaught exception', { name: error.name, message: error.message }),
    );
    process.on('unhandledRejection', (reason) =>
      log.error('app', 'unhandled rejection', { reason: String(reason).slice(0, 300) }),
    );
    app.on('child-process-gone', (_e, d) =>
      log.error('app', 'child process gone', {
        type: d.type,
        reason: d.reason,
        exitCode: d.exitCode,
      }),
    );
    app.on('will-quit', () => {
      log.info('app', 'quitting');
      log.flushSync(); // lines still waiting in memory
    });
    const keymapFile = join(app.getPath('userData'), 'keymap.json');
    const initialKeymap = await loadKeymap(keymapFile);
    Menu.setApplicationMenu(null); // no menu bar at all
    registerAppProtocol();
    const settingsFile = join(app.getPath('userData'), 'window-settings.json');
    const settingsSink = createWindowSettingsSink(settingsFile);
    /** Set once the detached windows exist (below): they are as see-through as the main window. */
    let followOpacity: (opacity: number) => void = () => undefined;
    const windowSettings = {
      ...settingsSink,
      saveOpacity: (opacity: number): void => {
        settingsSink.saveOpacity(opacity);
        followOpacity(opacity);
      },
    };
    // Call alerts are opt-in and off by default (ADR-0029); the notification permission follows them.
    const alerts = createAlertPrefsService(await loadAlertPrefs(settingsFile), (prefs) =>
      windowSettings.saveAlertPrefs(prefs),
    );
    const browserMode = createBrowserMode(log); // nothing is created until it is first opened
    applySecurity(
      config,
      alerts.notificationsAllowed,
      browserMode.security,
      (contents) => contents === null || contents === mainWindow?.webContents,
    );
    const savedKeyEnabled = await loadKeyEnabled(settingsFile);
    const savedCaptureHidden = await loadCaptureHidden(settingsFile);
    const savedAlwaysOnTop = await loadAlwaysOnTop(settingsFile);
    const win = createMainWindow(
      await loadOpacity(settingsFile),
      savedAlwaysOnTop,
      savedCaptureHidden,
    );
    mainWindow = win;
    // Hidden from screen capture or not (saved; on by default, D-04). Applied again on every show.
    const captureVisibility = createCaptureVisibility(win, savedCaptureHidden, (hidden) =>
      windowSettings.saveCaptureHidden(hidden),
    );
    win.on('show', captureVisibility.reapply);
    const workAreaFor = (bounds: Rect): Rect => screen.getDisplayMatching(bounds).workArea;
    // A saved or remembered position may be on a screen that is gone: start inside a screen.
    floorOpacity(win);
    reclampToDisplay(win, workAreaFor);
    const reclamp = (): void => void reclampToDisplay(win, workAreaFor);
    screen.on('display-removed', reclamp);
    screen.on('display-metrics-changed', reclamp);
    /** Set once the detached windows exist (below); the window keys act on them too. */
    let ownWindows: Floats | null = null;
    // Hide/show key (D-03). Start Menu launch also brings the window back (single instance).
    const toggle = registerToggleShortcut(
      win,
      globalShortcut,
      initialKeymap.toggleWindow,
      savedKeyEnabled.toggleWindow,
      () => ownWindows?.anyShown() ?? false,
    );
    app.on('will-quit', toggle.unregister);
    // Click-through (D-29): off at every start; can only be switched on while its key works.
    let registeredKeys: WindowKeys | null = null;
    /** Set once the snip guard exists (below); the screenshot key calls it. */
    let pauseForScreenshot: () => void = () => undefined;
    const clickThroughControl = createClickThrough(win, {
      canEnable: () => registeredKeys?.isBound('toggleClickThrough') ?? false,
      onChange: (on) => {
        win.webContents.send(IPC.clickThroughChanged, on);
        ownWindows?.setClickThrough(on);
      },
    });
    clickThrough = clickThroughControl;
    // Move and resize keys (D-21), global like the toggle.
    const windowKeys = registerWindowKeys(
      win,
      globalShortcut,
      workAreaFor,
      initialKeymap,
      (opacity) => {
        windowSettings.saveOpacity(opacity);
        win.webContents.send(IPC.opacityChanged, opacity); // the Settings slider follows
      },
      () => clickThroughControl.toggle(),
      {
        onToggleCaptureVisibility: () => void captureVisibility.toggle(),
        onPauseOnTopForScreenshot: () => pauseForScreenshot(),
        onBrowserScroll: (direction) => browserMode.scroll(direction),
        onBrowserSendScreen: () => browserMode.sendScreen(),
        other: () => ownWindows?.shownBrowser() ?? null,
        onOtherMoved: () => ownWindows?.rememberPlace(),
        enabled: savedKeyEnabled,
      },
    );
    registeredKeys = windowKeys;
    app.on('will-quit', windowKeys.unregister);
    // After sleep or a screen lock Windows may have dropped global keys: register them again.
    // If the hide/show key cannot come back while the window is hidden, show the window (FR-10).
    const refreshShortcuts = (): boolean => {
      const toggleOk = toggle.reregister();
      windowKeys.reregister();
      // Without its key, click-through could not be turned off: switch it off.
      if (!windowKeys.isBound('toggleClickThrough')) clickThroughControl.set(false);
      if (!toggleOk && !win.isVisible()) win.show();
      floorOpacity(win); // never recover to a window that is too faint to find
      reclampToDisplay(win, workAreaFor, keepReachable); // it may hang past the edge on purpose
      return toggleOk;
    };
    // Windows can still hold the keys right after resume or unlock: try once more after 2 s.
    const recover = (): void => void retryOnce(refreshShortcuts, SHORTCUT_RETRY_MS);
    // Locking the screen or sleeping always gives the window its clicks back.
    const clicksBack = (): void => void clickThroughControl.set(false);
    powerMonitor.on('suspend', clicksBack);
    powerMonitor.on('lock-screen', clicksBack);
    powerMonitor.on('resume', recover);
    powerMonitor.on('unlock-screen', recover);
    // hostbridge://join/<code> links (D-10). Registered only in the installed app, so a dev run
    // never takes over the link from the real one.
    // The "--" in front of the link tells Chromium that nothing after it is a switch, so a crafted link
    // with a quote and a switch in it (checked by experiment, 2026-12-05) cannot add switches to the
    // launch. A test or dev launch with its own profile folder never takes the link over.
    if (app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) {
      app.setAsDefaultProtocolClient(APP_LINK_SCHEME, process.execPath, ['--']);
    }
    appLinks = createAppLinkService((code) => win.webContents.send(IPC.joinLink, code));
    appLinks.handleArgv(process.argv); // the link that started the app, if any
    for (const commandLine of earlyCommandLines) appLinks.handleArgv(commandLine);
    const alwaysOnTop = createAlwaysOnTop(
      win,
      (on) => windowSettings.saveAlwaysOnTop(on),
      savedAlwaysOnTop,
    );
    // Windows can drop the window out of the top band (another app on top, full screen, lock, sleep):
    // put it back after those events. No timer or polling; the short wait after blur lets the other
    // window finish taking the top before this one goes above it.
    // While a Windows snipping tool is up after a blur, the guard lowers the window and its reassert
    // does nothing until focus returns (or a safety timeout), so the capture overlay can go over it.
    // The browser's own window counts as this window: a click on it is not "another app".
    const stack = createWindowStack(win, alwaysOnTop, {
      focus: () => {
        focusStamp.markFocus();
        snipGuard.onFocus();
      },
      blur: () => {
        const blurAt = Date.now();
        setTimeout(() => {
          if (stack.focused() || focusStamp.otherFocusedSince(blurAt - STAMP_BEFORE_BLUR_MS))
            return;
          reassert();
        }, ALWAYS_ON_TOP_REASSERT_MS);
        snipGuard.onBlur();
      },
    });
    const snipGuard = createSnipGuard(
      {
        isDestroyed: () => win.isDestroyed(),
        isFocused: stack.focused,
        setAlwaysOnTop: (on) => win.setAlwaysOnTop(on),
      },
      stack,
      { log: (event) => log.info('app', event) },
    );
    pauseForScreenshot = () => void snipGuard.togglePause();
    const reassert = snipGuard.reassert;
    // Two HostBridge processes: when the user clicked the other one, do not raise this window again
    // after blur (that put it back above the clicked one). Only the blur reassert is skipped.
    const focusStamp = createFocusStamp();
    win.on('show', reassert);
    win.on('restore', reassert);
    win.on('closed', snipGuard.dispose);
    // Only when the flag was switched off by the system (the guard also stops a loop with reassert).
    win.on('always-on-top-changed', (_event, isOnTop) => {
      if (!isOnTop) reassert();
    });
    reassert(); // the window was made with the default level; raise it to the high one
    powerMonitor.on('resume', reassert);
    powerMonitor.on('unlock-screen', reassert);
    screen.on('display-metrics-changed', reassert);
    const keymap = createKeymapService(initialKeymap, {
      rebindGlobal: (action, accelerator) =>
        isWindowKeyAction(action)
          ? windowKeys.rebind(action, accelerator)
          : toggle.rebind(accelerator),
      persist: (map) => saveKeymap(keymapFile, map),
    });
    const keyEnabled = createKeyEnabledService(savedKeyEnabled, {
      applyGlobal: (action, on) =>
        isWindowKeyAction(action) ? windowKeys.setEnabled(action, on) : toggle.setEnabled(on),
      persist: (map) => saveKeyEnabled(settingsFile, map),
      onChanged: (action, on) => {
        if (on) return;
        // Without its key, click-through could not be turned off; without the hide/show key the
        // window cannot be hidden, so make sure it is shown (FR-10).
        if (action === 'toggleClickThrough') clickThroughControl.set(false);
        if (action === 'toggleWindow' && !win.isVisible()) win.show();
      },
    });
    const history = createHistoryService(historyDir(), safeStorage, log);
    registerIpcHandlers(
      win,
      config,
      createSecureStore(
        join(app.getPath('userData'), sessionFileName(config.selection.serverId)),
        safeStorage,
      ),
      keymap,
      windowSettings,
      appLinks,
      clickThroughControl,
      log,
      alwaysOnTop,
      captureVisibility,
      keyEnabled,
      history,
    ); // before the UI loads, so its first call has a handler
    // The browser and the subtitles in windows of their own (ADR-0039): made only when used.
    const floats = createFloats({
      win,
      createBrowserWindow: (bounds) => {
        const created = createFloatBrowserWindow(bounds);
        stack.add(created);
        return created;
      },
      createCaptionsWindow: createFloatCaptionsWindow,
      workAreaFor,
      mainWantsTop: alwaysOnTop.get,
      captureVisibility,
      clickThroughKey: () => keymap.get().toggleClickThrough,
      prefs: await loadFloatPrefs(settingsFile),
      savePrefs: (prefs) => windowSettings.saveFloatPrefs(prefs),
      places: await loadFloatPlaces(settingsFile),
      savePlaces: (places) => windowSettings.saveFloatPlaces(places),
      onPrefs: (prefs) => {
        browserMode.setDetached(prefs.browser);
        if (!win.isDestroyed()) win.webContents.send(FLOAT_IPC.prefs, prefs);
      },
      log: (event, data) => log.info('floats', event, data),
    });
    ownWindows = floats;
    followOpacity = floats.setOpacity;
    screen.on('display-removed', floats.reclamp);
    screen.on('display-metrics-changed', floats.reclamp);
    registerFloatIpc(win, floats);
    browserMode.attach({
      win,
      captureVisibility,
      floats,
      prefs: await loadBrowserPrefs(settingsFile),
      savePrefs: (prefs) => windowSettings.saveBrowserPrefs(prefs),
      getKeymap: () => keymap.get(),
      getKeyEnabled: () => keyEnabled.get(),
    });
    // If the page process dies, load the join screen again once; if it keeps dying, say so (a call is lost).
    const crashRecovery = createCrashRecovery({
      reload: () => {
        if (!win.isDestroyed()) win.webContents.reload();
      },
      giveUp: () => {
        void dialog
          .showMessageBox({
            type: 'error',
            title: 'HostBridge',
            message: 'HostBridge stopped working',
            detail: 'The window keeps failing to load. Restart HostBridge to try again.',
            buttons: ['Restart', 'Close'],
            defaultId: 0,
            cancelId: 1,
          })
          .then(({ response }) => {
            if (response === 0) app.relaunch();
            app.exit(0);
          });
      },
      log: (event, data) => log.error('app', `renderer ${event}`, data),
    });
    win.webContents.on('render-process-gone', (_e, d) => {
      log.error('app', 'renderer gone', { reason: d.reason, exitCode: d.exitCode });
      crashRecovery.onGone(d.reason);
    });
    // App updates from GitHub Releases (ADR-0017). Only an installed preprod or prod app checks;
    // dev runs and test launches (own profile folder) never do. Any failure stays inside the updater.
    const updatesOn =
      app.isPackaged && config.env !== 'dev' && !app.commandLine.hasSwitch('user-data-dir');
    if (updatesOn) {
      autoUpdater.autoDownload = false; // the user chooses Download
      autoUpdater.autoInstallOnAppQuit = true; // a downloaded update installs when the app closes
      autoUpdater.allowPrerelease = false;
      autoUpdater.allowDowngrade = false;
      autoUpdater.logger = null; // our own log is used
    }
    const updater = createUpdater({
      driver: updatesOn ? (autoUpdater as unknown as UpdateDriver) : null,
      log,
      onStatus: (status) => {
        if (!win.isDestroyed()) win.webContents.send(IPC.updatesStatus, status);
      },
    });
    registerUpdateIpc(win, updater);
    registerEnvironmentIpc(win, {
      environments: __HOSTBRIDGE_ENVIRONMENTS__,
      buildEnv: config.env,
      active: config.selection,
      file: environmentFile,
      log,
    });
    updater.start();
    app.on('will-quit', updater.stop);
    // Local subtitles (ADR-0016): nothing runs until the user switches them on.
    const subtitles = registerSubtitleIpc(win, log, settingsFile);
    browserMode.connect(subtitles); // lines are copied only while pasting is on
    win.webContents.on('did-start-loading', () => subtitles.stop()); // a reload drops the audio port
    registerAlertIpc(win, alerts);
    // History saves nothing unless the owner turned it on.
    registerHistoryIpc(win, log, history, settingsFile);
    // The page decodes video only while the window is really visible (hide() keeps the page "visible").
    const sendVisibility = (): void => {
      if (win.isDestroyed()) return;
      win.webContents.send(IPC.windowVisibility, {
        visible: win.isVisible() && !win.isMinimized(),
      });
      // Subtitles in their own window go on while the main window is minimized.
      subtitles.setWindowVisible(win.isMinimized() ? floats.getPrefs().captions : win.isVisible());
    };
    win.on('show', sendVisibility);
    win.on('hide', sendVisibility);
    win.on('minimize', sendVisibility);
    win.on('restore', sendVisibility);
    win.webContents.on('did-finish-load', sendVisibility); // a reloaded page learns the state at once
    win.webContents.on('did-fail-load', (_e, code, desc) =>
      log.error('app', 'page failed to load', { code, desc }),
    );
    loadMainWindow(win);
  });

  // Closing the window ends the app (FR-09). There is no tray icon (D-06).
  app.on('window-all-closed', () => app.quit());
}
