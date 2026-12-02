import { createRequire } from 'node:module';
import { join } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';

// In plain Node, loading the 'electron' package returns the path to the Electron executable.
const electronPath = createRequire(__filename)('electron') as string;
const appDir = join(__dirname, '..');

let app: ElectronApplication;

// Set HOSTBRIDGE_EXE to the packaged app (release/win-unpacked/HostBridge.exe) to test that.
const packagedExe = process.env['HOSTBRIDGE_EXE'];

test.beforeEach(async () => {
  app = await electron.launch(
    packagedExe
      ? { executablePath: packagedExe }
      : { executablePath: electronPath, args: [appDir] },
  );
});

test.afterEach(async () => {
  await app.close();
});

test('starts with secure defaults and shows app info', async () => {
  const page = await app.firstWindow();

  // The UI loads and gets its data through the preload bridge and a validated IPC channel.
  await expect(page.getByRole('heading', { name: 'HostBridge' })).toBeVisible();
  await expect(page.getByText('Hidden from screen capture')).toBeVisible();
  await expect(page.getByText('On', { exact: true })).toBeVisible();

  // It is served from the app origin.
  expect(page.url()).toMatch(/^app:\/\/hostbridge\//);

  // No Node in the renderer; the bridge exposes exactly one method and nothing raw.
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
  expect(exposure.bridgeKeys).toEqual(['getAppInfo']);
});

test('main process state: one window, capture exclusion on by default', async () => {
  await app.firstWindow();
  const state = await app.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows();
    return { count: windows.length, protected: windows[0]?.isContentProtected() };
  });
  expect(state.count).toBe(1);
  expect(state.protected).toBe(true);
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
