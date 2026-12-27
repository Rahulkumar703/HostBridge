import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

// The browser and the subtitles in windows of their own (ADR-0039), with a local page only.
const electronPath = createRequire(__filename)('electron') as string;
const appDir = join(__dirname, '..');

test.skip(!!process.env['HOSTBRIDGE_EXE'], 'a packaged app ignores the test home page');

let server: Server;
let home: string;
let userData: string;
let app: ElectronApplication;
let page: Page;

async function launch(): Promise<void> {
  app = await electron.launch({
    executablePath: electronPath,
    args: [appDir, `--user-data-dir=${userData}`],
    env: { ...(process.env as Record<string, string>), HOSTBRIDGE_BROWSER_HOME: home },
  });
  page = await app.firstWindow();
  await expect(page.getByRole('heading', { name: 'HostBridge' })).toBeVisible();
}

/** A window by its page, from main. */
const info = (name: 'float.html' | 'captions.html?window') =>
  app.evaluate(({ BrowserWindow }, part) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes(part));
    if (!win) return null;
    return {
      visible: win.isVisible(),
      hidden: win.isContentProtected(),
      onTop: win.isAlwaysOnTop(),
      opacity: win.getOpacity(),
      focusable: win.isFocusable(),
      bounds: win.getBounds(),
      sites: win.contentView.children
        .filter((child) => 'webContents' in child)
        .map((child) => ({
          url: (child as Electron.WebContentsView).webContents.getURL(),
          visible: child.getVisible(),
          bounds: child.getBounds(),
        })),
    };
  }, name);

const picture = async (name: 'float.html' | 'captions.html?window', file: string) => {
  const data = await app.evaluate(async ({ BrowserWindow }, part) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes(part));
    return (await win?.webContents.capturePage())?.toPNG().toString('base64');
  }, name);
  await test.info().attach(file, { body: Buffer.from(data ?? '', 'base64') });
  return Buffer.from(data ?? '', 'base64');
};

const floatPage = async (): Promise<Page> => {
  await expect.poll(() => app.windows().some((w) => w.url().includes('float.html'))).toBe(true);
  return app.windows().find((w) => w.url().includes('float.html')) as Page;
};

test.beforeAll(async () => {
  server = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end('<!doctype html><title>Site</title><body style="background:#fff">site</body>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  home = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
test.afterAll(() => server.close());
test.beforeEach(async () => {
  userData = mkdtempSync(join(tmpdir(), 'hostbridge-floats-'));
  await launch();
});
test.afterEach(async () => {
  await app.close();
  rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('the website moves to its own window and back without loading again', async () => {
  await page.evaluate(() => window.hostbridge.browser.open());
  await expect
    .poll(() => page.evaluate(async () => (await window.hostbridge.browser.getState()).loading))
    .toBe(false);
  // Something only this page load knows.
  await app.evaluate(
    ({ webContents }, origin) =>
      webContents
        .getAllWebContents()
        .find((c) => c.getURL().startsWith(origin))
        ?.executeJavaScript('window.kept = 1'),
    home,
  );
  await page.evaluate(() => window.hostbridge.floats.setPrefs({ browser: true }));
  const float = await floatPage();
  await expect.poll(async () => (await info('float.html'))?.sites[0]?.visible).toBe(true);
  const now = await info('float.html');
  expect(now).toMatchObject({ visible: true, hidden: true, onTop: true });
  // As see-through as the main window, also when that changes.
  expect(now?.opacity).toBeCloseTo(1, 1);
  await page.evaluate(() => window.hostbridge.setOpacity(0.6));
  expect((await info('float.html'))?.opacity).toBeCloseTo(0.6, 1);
  expect(now?.sites[0]?.url).toBe(home);
  await expect(float.getByTestId('website-host')).toHaveAttribute('title', /127\.0\.0\.1/);

  // Lock: the address bar goes, and the website gets its room.
  const before = now?.sites[0]?.bounds.height ?? 0;
  await float.getByRole('button', { name: /^Lock/ }).click();
  await expect(float.getByTestId('browser-bar')).toBeHidden();
  await expect
    .poll(async () => (await info('float.html'))?.sites[0]?.bounds.height ?? 0)
    .toBeGreaterThan(before);
  await picture('float.html', 'float-locked.png');

  // Plain panels: every window at once.
  const glass = (at: Page) => at.evaluate(() => document.documentElement.dataset['glass']);
  await page.evaluate(() => window.hostbridge.floats.setPrefs({ plainPanels: true }));
  await expect.poll(() => glass(float)).toBe('off');
  await expect.poll(() => glass(page)).toBe('off');

  // Always on top: with the main window.
  await page.evaluate(() => window.hostbridge.setAlwaysOnTop(false));
  expect((await info('float.html'))?.onTop).toBe(false);
  await page.evaluate(() => window.hostbridge.setAlwaysOnTop(true));
  expect((await info('float.html'))?.onTop).toBe(true);

  // Hidden from screen share or not: the choice for the main window is for this one too.
  await page.evaluate(() => window.hostbridge.setContentProtection(false));
  expect((await info('float.html'))?.hidden).toBe(false);
  await page.evaluate(() => window.hostbridge.setContentProtection(true));
  expect((await info('float.html'))?.hidden).toBe(true);

  await float.getByRole('button', { name: 'Put back into HostBridge' }).click();
  await expect.poll(() => info('float.html')).toBeNull();
  const kept = await app.evaluate(
    ({ webContents }, origin) =>
      webContents
        .getAllWebContents()
        .find((c) => c.getURL().startsWith(origin))
        ?.executeJavaScript('window.kept'),
    home,
  );
  expect(kept).toBe(1);
  const state = await page.evaluate(() => window.hostbridge.browser.getState());
  expect(state).toMatchObject({ open: true, detached: false });
});

/** Which of the two windows Windows itself has in front; one question to it, no polling. */
const inFront = async (): Promise<'main' | 'browser' | 'unknown'> => {
  const handles = await app.evaluate(({ BrowserWindow }) => {
    const handle = (float: boolean) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().includes('float.html') === float)
        ?.getNativeWindowHandle()
        .readBigInt64LE()
        .toString();
    return [handle(false), handle(true)];
  });
  const script = `Add-Type -Name W -Namespace Z -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetTopWindow(System.IntPtr h); [DllImport("user32.dll")] public static extern System.IntPtr GetWindow(System.IntPtr h, uint c);'
$h = [Z.W]::GetTopWindow([IntPtr]::Zero)
while ($h -ne [IntPtr]::Zero) { $n = $h.ToInt64(); if ($n -eq ${handles[0]} -or $n -eq ${handles[1]}) { $n; break }; $h = [Z.W]::GetWindow($h, 2) }`;
  const first = execFileSync('powershell', ['-NoProfile', '-Command', script]).toString().trim();
  return first === handles[1] ? 'browser' : first === handles[0] ? 'main' : 'unknown';
};

test('the window that was clicked last stays in front', async () => {
  await page.evaluate(() => window.hostbridge.floats.setPrefs({ browser: true }));
  await page.evaluate(() => window.hostbridge.browser.open());
  await floatPage();
  await expect.poll(async () => (await info('float.html'))?.visible).toBe(true);
  // What a click does first: Windows gives the window the focus.
  const focus = async (float: boolean) => {
    await app.evaluate(({ BrowserWindow }, wanted) => {
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().includes('float.html') === wanted)
        ?.focus();
    }, float);
    await page.waitForTimeout(700); // longer than the main window waits before it goes back on top
  };
  await focus(false);
  expect(await inFront()).toBe('main');
  await focus(true);
  expect(await inFront()).toBe('browser');
  await focus(false);
  expect(await inFront()).toBe('main');
});

test('the browser window closes the browser, and goes away with the main window hidden', async () => {
  await page.evaluate(() => window.hostbridge.floats.setPrefs({ browser: true }));
  await page.evaluate(() => window.hostbridge.browser.open());
  const float = await floatPage();
  await expect.poll(async () => (await info('float.html'))?.visible).toBe(true);
  const main = (run: 'hide' | 'show') =>
    app.evaluate(({ BrowserWindow }, action) => {
      const win = BrowserWindow.getAllWindows().find(
        (w) => !/float\.html|captions\.html/.test(w.webContents.getURL()),
      );
      win?.[action]();
    }, run);
  await main('hide');
  expect((await info('float.html'))?.visible).toBe(false);
  await main('show');
  expect(await info('float.html')).toMatchObject({ visible: true, hidden: true });
  // The same with the main window minimized: hiding takes the browser along.
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !/float/.test(w.webContents.getURL()));
    win?.minimize();
    win?.hide();
  });
  await expect.poll(async () => (await info('float.html'))?.visible).toBe(false);
  await main('show');
  await expect.poll(async () => (await info('float.html'))?.visible).toBe(true);
  await float.getByRole('button', { name: 'Close browser' }).click();
  await expect.poll(() => info('float.html')).toBeNull();
  expect((await page.evaluate(() => window.hostbridge.browser.getState())).open).toBe(false);
});

test('subtitles float over the desktop: see-through, on top, hidden from capture', async () => {
  await page.evaluate(() => window.hostbridge.floats.setPrefs({ captions: true }));
  const say = (text: string) =>
    page.evaluate(
      (words) => window.hostbridge.floats.setCaptions([{ name: '', tone: 0, text: words }]),
      text,
    );
  // Usable on its own: the main window may be minimized.
  await app.evaluate(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows())
      if (!w.webContents.getURL().includes('captions.html')) w.minimize();
  });
  await say('hello');
  await expect.poll(async () => (await info('captions.html?window'))?.visible).toBe(true);
  const one = await info('captions.html?window');
  expect(one).toMatchObject({ hidden: true, onTop: true, focusable: false });
  await picture('captions.html?window', 'captions.png');

  // The corner is empty (see-through), and the window is dragged by its whole surface.
  const corner = await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().includes('captions.html?window'),
    );
    const image = await win?.webContents.capturePage();
    return [...(image?.toBitmap().subarray(0, 4) ?? [])];
  });
  expect(corner).toEqual([0, 0, 0, 0]);

  // Two lines: it grows upwards and its bottom edge stays.
  await say('a much longer sentence that needs two lines '.repeat(3));
  await expect
    .poll(async () => (await info('captions.html?window'))?.bounds.height ?? 0)
    .toBeGreaterThan(one?.bounds.height ?? 0);
  const two = await info('captions.html?window');
  const bottom = (at: typeof one) => (at?.bounds.y ?? 0) + (at?.bounds.height ?? 0);
  expect(Math.abs(bottom(two) - bottom(one))).toBeLessThanOrEqual(1); // screen scaling rounds

  await page.evaluate(() => window.hostbridge.floats.setCaptions([]));
  await expect.poll(async () => (await info('captions.html?window'))?.visible).toBe(false);
  // Its own button puts them back into HostBridge.
  await say('back again');
  await expect.poll(async () => (await info('captions.html?window'))?.visible).toBe(true);
  const own = app.windows().find((w) => w.url().includes('captions.html?window')) as Page;
  // It stays in one place while the words change, so it can be pressed.
  const place = async () => (await own.getByRole('button').boundingBox())?.x ?? -1;
  const before = await place();
  await say('back again with a good many more words than there were before');
  await expect(own.getByTestId('caption-row')).toContainText('many more words');
  expect(Math.abs((await place()) - before)).toBeLessThanOrEqual(1);
  await own.getByRole('button', { name: 'Put captions back into HostBridge' }).click();
  await expect.poll(() => info('captions.html?window')).toBeNull();
  expect((await page.evaluate(() => window.hostbridge.floats.getPrefs())).captions).toBe(false);
});
