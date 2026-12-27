import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';

// In plain Node, loading the 'electron' package returns the path to the Electron executable.
const electronPath = createRequire(__filename)('electron') as string;
const appDir = join(__dirname, '..');

let app: ElectronApplication;

// Set HOSTBRIDGE_EXE to the packaged app (release/win-unpacked/HostBridge.exe) to test that.
const packagedExe = process.env['HOSTBRIDGE_EXE'];

// Every test runs with its own empty profile folder, so it never reads or changes the real app's
// saved settings (opacity, key map, sign-in).
let userData: string;
const profileArg = () => `--user-data-dir=${userData}`;

test.beforeEach(async () => {
  userData = mkdtempSync(join(tmpdir(), 'hb-e2e-'));
  app = await electron.launch(
    packagedExe
      ? { executablePath: packagedExe, args: [profileArg()] }
      : { executablePath: electronPath, args: [appDir, profileArg()] },
  );
});

test.afterEach(async () => {
  await app.close().catch(() => undefined);
  rmSync(userData, { recursive: true, force: true });
});

test('starts with secure defaults and shows app info', async () => {
  const page = await app.firstWindow();

  // The UI loads and gets its data through the preload bridge and a validated IPC channel.
  await expect(page.getByRole('heading', { name: 'HostBridge' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: /^Window & privacy/ }).click();
  await expect(page.getByRole('switch', { name: 'Hide from screen share' })).toBeChecked();

  // It is served from the app origin.
  expect(page.url()).toMatch(/^app:\/\/hostbridge\//);

  // No Node in the renderer; the bridge exposes exactly only typed methods and nothing raw.
  const exposure = await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    return {
      require: typeof w['require'],
      process: typeof w['process'],
      ipcRenderer: typeof w['ipcRenderer'],
      bridgeKeys: Object.keys(window.hostbridge),
    };
  });
  expect(exposure.require).toBe('undefined');
  expect(exposure.process).toBe('undefined');
  expect(exposure.ipcRenderer).toBe('undefined');
  expect(exposure.bridgeKeys).toEqual([
    'subtitles', // grouped subtitle methods (port handoff, start, stop, status)
    'history', // grouped room-history methods
    'updates', // grouped auto-update methods
    'browser', // grouped browser mode methods (ADR-0033)
    'floats', // the browser and the subtitles in windows of their own (ADR-0039)
    'openLogs', // opens the fixed log folder; takes nothing from the page
    'openExternalLink', // opens a help page from a fixed list, by id only
    'log', // one-way log line to the main process (schema-checked)
    'getAppInfo',
    'getConfig',
    'getEnvironmentState',
    'setEnvironmentSelection',
    'checkServerAddress',
    'checkServer',
    'getAlertPrefs',
    'setAlertPrefs',
    'addServer',
    'removeServer',
    'restartApp',
    'setContentProtection',
    'controlWindow',
    'getWindowState',
    'onWindowState',
    'getAlwaysOnTop',
    'setAlwaysOnTop',
    'onWindowVisibility',
    'setClickThrough',
    'onClickThroughChange',
    'onOpacityChange',
    'takePendingJoinCode',
    'onJoinLink',
    'setOpacity',
    'login',
    'register',
    'refreshSession',
    'clearRefreshToken',
    'listCaptureSources',
    'copyText',
    'copySubtitleText',
    'getKeymap',
    'setShortcut',
    'getKeyEnabled',
    'setKeyEnabled',
    'armComputerSound',
    'selectCaptureSource',
  ]);
});

test('opacity changes the real window, never below 30%, and the move keys are registered', async () => {
  const page = await app.firstWindow();
  expect(
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getOpacity()),
  ).toBe(1);

  await page.evaluate(() => window.hostbridge.setOpacity(0.5));
  const applied = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.getOpacity(),
  );
  expect(applied).toBeCloseTo(0.5, 1);

  // Out-of-range values are refused before they reach the window.
  await expect(page.evaluate(() => window.hostbridge.setOpacity(0.05))).rejects.toThrow();
  const after = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.getOpacity(),
  );
  expect(after).toBeCloseTo(0.5, 1);

  const registered = await app.evaluate(({ globalShortcut }) =>
    [
      'Control+Alt+C',
      'Control+Alt+S',
      'Control+Alt+Left',
      'Control+Alt+Down',
      'Control+Alt+=',
      'Control+Alt+-',
    ].map((k) => globalShortcut.isRegistered(k)),
  );
  expect(registered).toEqual([true, true, true, true, true, true]);
});

test('a join link fills in the join screen at start and while running, and never joins', async () => {
  await app.close(); // this test starts its own instance with a link on the command line
  const code = 'ABCDEFGH23';
  app = await electron.launch({
    executablePath: electronPath,
    args: [appDir, profileArg(), `hostbridge://join/${code}`],
  });
  const page = await app.firstWindow();
  await expect(page.getByLabel('Room code')).toHaveValue('ABC-DEFG-H23');

  // A link that arrives while the app runs (what a second launch delivers), including a hostile one.
  await app.evaluate(({ app: electronApp }) => {
    electronApp.emit('second-instance', {}, [
      'HostBridge.exe',
      'hostbridge://join/KMNPQRST23?autojoin=1',
    ]);
  });
  await page.waitForTimeout(300);
  await expect(page.getByLabel('Room code')).toHaveValue('ABC-DEFG-H23'); // refused: query string
  await app.evaluate(({ app: electronApp }) => {
    electronApp.emit('second-instance', {}, ['HostBridge.exe', 'hostbridge://join/KMNPQRST23']);
  });
  await expect(page.getByLabel('Room code')).toHaveValue('KMN-PQRS-T23');

  // Still on the join screen: nothing joined by itself.
  await expect(page.getByRole('button', { name: /^Join/ })).toBeVisible();
});

test('opening the app again shows the already running, hidden window instead of a second one', async () => {
  await app.firstWindow();
  const isVisible = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.hide());
  expect(await isVisible()).toBe(false);

  // What the Start Menu icon does: start the program again, with the same user data.
  const again = packagedExe
    ? spawnSync(packagedExe, [profileArg()], { timeout: 30_000 })
    : spawnSync(electronPath, [appDir, profileArg()], { timeout: 30_000 });
  expect(again.status).toBe(0); // the second start ends by itself

  await expect.poll(isVisible, { timeout: 10_000 }).toBe(true);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});

/** The extended window style bits of a window, read from Windows itself (not from Electron). */
function extendedStyle(hwnd: number): number {
  const script =
    'Add-Type -MemberDefinition \'[DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int i);\' -Name Win -Namespace Native; ' +
    `[int64][Native.Win]::GetWindowLongPtr([IntPtr]${hwnd}, -20)`;
  const result = spawnSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' });
  return Number(result.stdout.trim());
}
const WS_EX_TRANSPARENT = 0x20;

test('click-through is off at start, passes clicks through when on, and can always be turned off', async () => {
  const page = await app.firstWindow();
  const hwnd = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.getNativeWindowHandle().readUInt32LE(0),
  );
  expect(hwnd).toBeTruthy();
  const info = await page.evaluate(() => window.hostbridge.getAppInfo());
  expect(info.clickThrough).toBe(false); // always off when the app starts
  expect(extendedStyle(hwnd!) & WS_EX_TRANSPARENT).toBe(0);

  // On: Windows now treats the window as transparent to the mouse.
  expect(await page.evaluate(() => window.hostbridge.setClickThrough(true))).toBe(true);
  expect(extendedStyle(hwnd!) & WS_EX_TRANSPARENT).toBe(WS_EX_TRANSPARENT);

  // A second start from the Start Menu gives the window its clicks back.
  const again = packagedExe
    ? spawnSync(packagedExe, [profileArg()], { timeout: 30_000 })
    : spawnSync(electronPath, [appDir, profileArg()], { timeout: 30_000 });
  expect(again.status).toBe(0);
  await expect
    .poll(() => page.evaluate(() => window.hostbridge.getAppInfo().then((i) => i.clickThrough)))
    .toBe(false);
  expect(extendedStyle(hwnd!) & WS_EX_TRANSPARENT).toBe(0);

  // It cannot be turned on while the window is hidden (the person could not find it again).
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.hide());
  expect(await page.evaluate(() => window.hostbridge.setClickThrough(true))).toBe(false);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.show());

  // On again, then off again: off always works.
  expect(await page.evaluate(() => window.hostbridge.setClickThrough(true))).toBe(true);
  expect(await page.evaluate(() => window.hostbridge.setClickThrough(false))).toBe(false);
  expect(extendedStyle(hwnd!) & WS_EX_TRANSPARENT).toBe(0);
});

test('always on top is on at start, changes the real window, and is remembered', async () => {
  const page = await app.firstWindow();
  const isTop = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isAlwaysOnTop());
  expect(await isTop()).toBe(true);
  expect(await page.evaluate(() => window.hostbridge.getAlwaysOnTop())).toBe(true);

  expect(await page.evaluate(() => window.hostbridge.setAlwaysOnTop(false))).toBe(false);
  expect(await isTop()).toBe(false);

  // Hiding and showing the window does not change it.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.hide());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.show());
  expect(await isTop()).toBe(false);

  // Saved to the profile, so a fresh start with the same profile keeps it.
  const file = join(userData, 'window-settings.json');
  await expect
    .poll(
      () =>
        existsSync(file) &&
        (JSON.parse(readFileSync(file, 'utf8')) as { alwaysOnTop?: boolean }).alwaysOnTop,
    )
    .toBe(false);
  await app.close();
  app = await electron.launch(
    packagedExe
      ? { executablePath: packagedExe, args: [profileArg()] }
      : { executablePath: electronPath, args: [appDir, profileArg()] },
  );
  await app.firstWindow();
  expect(await isTop()).toBe(false);
  const page2 = await app.firstWindow();
  expect(await page2.evaluate(() => window.hostbridge.setAlwaysOnTop(true))).toBe(true);
  expect(await isTop()).toBe(true);
});

test('the window tells the page when it is hidden or minimized, so video can stop decoding', async () => {
  const page = await app.firstWindow();
  await page.evaluate(() => {
    const w = window as unknown as { __vis: boolean[] };
    w.__vis = [];
    window.hostbridge.onWindowVisibility((s) => w.__vis.push(s.visible));
  });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.hide());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.show());
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __vis: boolean[] }).__vis))
    .toEqual([false, true]);
});

test('the window draws its own title bar: no system frame, working buttons, close ends the app', async () => {
  const page = await app.firstWindow();
  await expect(page.getByText('HostBridge', { exact: true }).first()).toBeVisible();

  // No system frame: the content fills the whole window.
  const sizes = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    return { outer: win?.getBounds().height, inner: win?.getContentBounds().height };
  });
  // A system title bar and borders would add about 40 px; allow for display-scaling rounding.
  expect(Math.abs((sizes.outer ?? 0) - (sizes.inner ?? 0))).toBeLessThan(5);

  const isMaximized = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMaximized());
  await page.getByRole('button', { name: 'Maximize window' }).click();
  await expect.poll(isMaximized).toBe(true);
  await page.getByRole('button', { name: 'Restore window' }).click();
  await expect.poll(isMaximized).toBe(false);

  await page.getByRole('button', { name: 'Minimize window' }).click();
  await expect
    .poll(() =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMinimized()),
    )
    .toBe(true);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.restore());

  // Closing the window ends the app (FR-09).
  const closed = app.waitForEvent('close');
  await page.getByRole('button', { name: 'Close window' }).click();
  await closed;
});

test('main process state: one window, secure web preferences, capture exclusion on', async () => {
  await app.firstWindow();
  const state = await app.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows();
    // getLastWebPreferences exists at runtime but is missing from Electron's public typings.
    // Used only in this test; if a future Electron removes it, replace with a renderer-side check.
    const contents = windows[0]?.webContents as unknown as
      { getLastWebPreferences?: () => Record<string, unknown> } | undefined;
    const prefs = contents?.getLastWebPreferences?.();
    return {
      count: windows.length,
      protected: windows[0]?.isContentProtected(),
      contextIsolation: prefs?.contextIsolation,
      nodeIntegration: prefs?.nodeIntegration,
      sandbox: prefs?.sandbox,
      webSecurity: prefs?.webSecurity,
    };
  });
  expect(state.count).toBe(1);
  expect(state.protected).toBe(true);
  // The effective settings, not just what the source says (SEC-01).
  expect(state.contextIsolation).toBe(true);
  expect(state.nodeIntegration).toBe(false);
  expect(state.sandbox).toBe(true);
  expect(state.webSecurity).toBe(true);
});

test('sends a Content-Security-Policy and blocks navigation away from the app', async () => {
  const page = await app.firstWindow();
  await expect(page.getByRole('heading', { name: 'HostBridge' })).toBeVisible();

  const csp = await page.evaluate(async () => {
    const response = await fetch(location.href);
    return response.headers.get('content-security-policy');
  });
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("object-src 'none'");

  await page.evaluate(() => {
    location.href = 'https://example.com/';
  });
  await page.waitForTimeout(500);
  expect(page.url()).toMatch(/^app:\/\/hostbridge\//);
});

test('never opens new windows, even when page script asks for one', async () => {
  const page = await app.firstWindow();
  await expect(page.getByRole('heading', { name: 'HostBridge' })).toBeVisible();

  await page.evaluate(() => {
    window.open('https://example.com/', '_blank');
  });
  await page.waitForTimeout(500);
  const count = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  expect(count).toBe(1);
});

test('screen capture is not granted without the (not yet built) source picker', async () => {
  const page = await app.firstWindow();
  await expect(page.getByRole('heading', { name: 'HostBridge' })).toBeVisible();

  // Chromium needs a user gesture for getDisplayMedia; simulate a click so the failure we see
  // is the missing source handler, not the gesture check.
  const outcome = await page.evaluate(async () => {
    const button = document.createElement('button');
    document.body.appendChild(button);
    return new Promise<string>((resolve) => {
      button.addEventListener('click', () => {
        navigator.mediaDevices
          .getDisplayMedia({ video: true })
          .then((stream) => {
            stream.getTracks().forEach((track) => track.stop());
            resolve('granted');
          })
          .catch((error: unknown) => resolve(error instanceof Error ? error.name : 'error'));
      });
      button.click();
    });
  });
  expect(outcome).not.toBe('granted');
});

test('denies permissions other than camera, microphone and screen capture', async () => {
  const page = await app.firstWindow();
  await expect(page.getByRole('heading', { name: 'HostBridge' })).toBeVisible();

  const errorCode = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          () => resolve(0),
          (error) => resolve(error.code),
        );
      }),
  );
  expect(errorCode).toBe(1); // PERMISSION_DENIED
});
