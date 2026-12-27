import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { joinCall, launchClient, registerAccount, writeTestSettings, type Client } from './helpers';
import { cleanLocalDatabase } from './global-setup';

// Browser mode (ADR-0033) in a real room: the website is a native view above the page, so this
// checks real rectangles (it may never cover the app's own controls) and that the call goes on.
// The website is a local page; the subtitle engine is faked (no model download).
const outDir = join(__dirname, '..', 'test-results-call', 'browser');
let server: Server;

test.beforeAll(async () => {
  server = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html');
    if (_request.url === '/chat') {
      response.end(
        '<title>Fake chat</title><body><form><div id="prompt-textarea" contenteditable="true"></div>' +
          '<button type="button" data-testid="send-button" disabled>Send</button></form></body>',
      );
      return;
    }
    response.end(
      '<title>Test site</title><body style="margin:0;background:#ffdd00;font:20px sans-serif">' +
        '<h1>Test website</h1><input id="t" autofocus></body>',
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env['HOSTBRIDGE_BROWSER_HOME'] =
    `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/`;
});
test.afterAll(() => {
  delete process.env['HOSTBRIDGE_BROWSER_HOME'];
  server.close();
});

async function fakeEngine(client: Client): Promise<void> {
  await client.app.evaluate(({ BrowserWindow, ipcMain }) => {
    const win = BrowserWindow.getAllWindows()[0]!;
    for (const channel of ['subtitles:start', 'subtitles:stop', 'subtitles:getStatus']) {
      ipcMain.removeHandler(channel);
    }
    ipcMain.removeAllListeners('subtitles:port');
    let port: Electron.MessagePortMain | null = null;
    ipcMain.on('subtitles:port', (event) => {
      port = event.ports[0] ?? null;
      (globalThis as { hbSay?: unknown }).hbSay = (line: unknown) => port?.postMessage(line);
    });
    ipcMain.handle('subtitles:start', () => {
      win.webContents.send('subtitles:status', { state: 'on' });
      [
        'good morning everyone and welcome to the weekly sync',
        'can you explain how the spring boot starter works',
        'a longer line that has to wrap inside the narrow bar at the smallest window size ok',
      ].forEach((text, seq) =>
        port?.postMessage({ sourceId: 'mic:guest:fake', seq, text, final: true }),
      );
    });
    ipcMain.handle('subtitles:stop', () => {
      win.webContents.send('subtitles:status', { state: 'off' });
    });
    ipcMain.handle('subtitles:getStatus', () => ({ state: 'off' }));
  });
}

/** One more line from the fake engine. */
let lineSeq = 100;
const say = (client: Client, text: string, final = true) =>
  client.app.evaluate(
    (_electron, line) =>
      (globalThis as unknown as { hbSay(line: unknown): void }).hbSay({
        sourceId: 'mic:guest:fake',
        ...line,
      }),
    { seq: (lineSeq += 1), text, final },
  );

/** Window settings for a test: visible to capture, so the pictures are not black. */
const settings =
  () =>
  (dir: string): void =>
    writeTestSettings(dir, { captureHidden: false });

const resize = async (client: Client, width: number, height: number): Promise<void> => {
  await client.app.evaluate(
    ({ BrowserWindow }, s) =>
      BrowserWindow.getAllWindows()
        .find((w) => !w.getParentWindow())!
        .setSize(s[0]!, s[1]!),
    [width, height],
  );
  // Windows may make the smallest window a pixel or two larger.
  await expect
    .poll(async () => Math.abs((await client.page.evaluate(() => innerWidth)) - width))
    .toBeLessThanOrEqual(4);
};

/** Moves the mouse over the website, as Windows would report it. */
const moveOverSite = (client: Client, y: number) =>
  client.app.evaluate(({ session, webContents }, at) => {
    const browser = session.fromPartition('persist:hb-browser');
    webContents
      .getAllWebContents()
      .find((c) => c.session === browser)
      ?.sendInputEvent({ type: 'mouseMove', x: 100, y: at });
  }, y);
/** A key while the website has the keyboard. */
const pressInSite = (client: Client, keyCode: string) =>
  client.app.evaluate(({ session, webContents }, key) => {
    const browser = session.fromPartition('persist:hb-browser');
    const site = webContents.getAllWebContents().find((c) => c.session === browser);
    site?.focus();
    site?.sendInputEvent({ type: 'keyDown', keyCode: key });
    site?.sendInputEvent({ type: 'keyUp', keyCode: key });
  }, keyCode);
/** A new room with the camera off, subtitles on and the browser open. */
async function openBrowserCall(page: Client['page']): Promise<void> {
  await page.getByRole('button', { name: 'Create room' }).click();
  await page.getByRole('button', { name: 'Turn camera off' }).click({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Turn captions on' }).click();
  await page.getByRole('button', { name: 'Browser', exact: true }).click();
}

/** The address bar hides itself: this brings it back the way a person does. */
async function showBar(client: Client): Promise<void> {
  const bar = client.page.getByTestId('browser-bar');
  if ((await bar.getAttribute('data-shown')) !== 'true') {
    await moveOverSite(client, 80);
    await moveOverSite(client, 1);
  }
  await expect(bar).toHaveAttribute('data-shown', 'true');
  await bar.hover({ position: { x: 4, y: 4 } });
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The website's native view, or null when there is none. */
const site = (client: Client) =>
  client.app.evaluate(({ BrowserWindow, WebContentsView }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.getParentWindow())!;
    const view = win.contentView.children.find(
      (child) =>
        child instanceof WebContentsView &&
        child.webContents !== win.webContents &&
        !child.webContents.getURL().endsWith('/captions.html'),
    );
    return view ? { visible: view.getVisible(), bounds: view.getBounds() } : null;
  });

/** The captions drawn over the website, or null when they do not show. */
const captionView = (client: Client) =>
  client.app.evaluate(async ({ BrowserWindow, WebContentsView }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.getParentWindow())!;
    for (const child of win.contentView.children) {
      if (!(child instanceof WebContentsView) || !child.getVisible()) continue;
      if (!child.webContents.getURL().endsWith('/captions.html')) continue;
      return (await child.webContents
        .executeJavaScript(
          `({
        text: document.body.innerText,
        fits: document.documentElement.scrollHeight <= innerHeight + 1 &&
          document.documentElement.scrollWidth <= innerWidth + 1,
        clear: getComputedStyle(document.documentElement).backgroundColor +
          getComputedStyle(document.body).backgroundColor,
      })`,
        )
        .then((page: object) => ({ ...page, bounds: child.getBounds() }))) as {
        text: string;
        fits: boolean;
        clear: string;
        bounds: Rect;
      };
    }
    return null;
  });

/** A picture of the real window with the website in it (page screenshots cannot show it). */
async function picture(client: Client, name: string): Promise<void> {
  const png = await client.app.evaluate(async ({ BrowserWindow, desktopCapturer }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.getParentWindow())!;
    const [width, height] = win.getSize() as [number, number];
    const id = win.getMediaSourceId();
    const list = await desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize: { width, height },
    });
    return (
      list
        .find((s) => s.id === id)
        ?.thumbnail.toPNG()
        .toString('base64') ?? null
    );
  });
  if (png) writeFileSync(join(outDir, `${name}.png`), Buffer.from(png, 'base64'));
}

const crosses = (a: Rect, b: Rect) =>
  a.x + 1 < b.x + b.width &&
  b.x + 1 < a.x + a.width &&
  a.y + 1 < b.y + b.height &&
  b.y + 1 < a.y + a.height;

/** What could be hiding the website, for a readable failure. */
const pageState = (page: Client['page']) =>
  page.evaluate(async () => ({
    state: await window.hostbridge.browser.getState(),
    focused: document.activeElement?.getAttribute('aria-label') ?? null,
    overlays: [...document.querySelectorAll('[role=dialog],[role=menu],[role=listbox]')].map(
      (el) => el.getAttribute('aria-label') ?? el.className,
    ),
    row: document.querySelector('[data-testid="video-row"]')?.className,
  }));

/** The website fills its box exactly and covers none of the app's own visible controls. */
async function checkLayout(client: Client, label: string, minHeight: number): Promise<void> {
  const { page } = client;
  const boxRect = async () => (await page.getByTestId('browser-box').boundingBox())!;
  await expect
    .poll(
      async () => {
        const [view, box] = [await site(client), await boxRect()];
        if (!view?.visible) return `hidden ${JSON.stringify({ box, ...(await pageState(page)) })}`;
        const off = (['x', 'y', 'width', 'height'] as const).some(
          (key) => Math.abs(view.bounds[key] - box[key]) > 1,
        );
        return off ? JSON.stringify({ view: view.bounds, box }) : 'fits';
      },
      { message: `${label}: website matches its box` },
    )
    .toBe('fits');
  const view = (await site(client))!.bounds;
  const covered = await page.evaluate(() =>
    [...document.querySelectorAll('button, input, [role="log"]')]
      .map((el) => ({ name: el.getAttribute('aria-label') ?? el.textContent ?? '', el }))
      // The hidden address bar is there for the keyboard only.
      .filter(({ el }) => !el.closest('.sr-only'))
      // The captions and their button are drawn again above the website.
      .filter(({ el }) => !el.closest('[data-testid="captions"]'))
      .filter(({ el }) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .map(({ name, el }) => {
        const r = el.getBoundingClientRect();
        return { name, x: r.x, y: r.y, width: r.width, height: r.height };
      })
      .filter((r) => r.width > 0 && r.height > 0),
  );
  expect(
    covered.filter((r) => crosses(r, view)).map((r) => r.name),
    `${label}: controls under the website`,
  ).toEqual([]);
  const size = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    scrolls: document.documentElement.scrollHeight > innerHeight + 1,
  }));
  expect(size.scrolls, `${label}: page scrolls`).toBe(false);
  expect(view.x + view.width, label).toBeLessThanOrEqual(size.width);
  expect(view.y + view.height, label).toBeLessThanOrEqual(size.height);
  expect.soft(view.height, `${label}: website height`).toBeGreaterThanOrEqual(minHeight);
  await picture(client, label);
}

test('a call with the browser fits at every size and the call goes on', async () => {
  test.setTimeout(150_000);
  mkdirSync(outDir, { recursive: true });
  await cleanLocalDatabase();
  const a = await launchClient({ prepareUserData: settings() });
  const b = await launchClient();
  try {
    await fakeEngine(a);
    await registerAccount(a.page, 'Alice');
    await openBrowserCall(a.page);
    const call = a.page.getByRole('region', { name: 'Call' });
    await expect(call).toBeVisible({ timeout: 20_000 });
    await expect(a.page.getByRole('region', { name: 'Browser' })).toBeVisible();
    await expect.poll(async () => (await captionView(a))?.text).toContain('smallest window size');
    await expect(a.page.getByRole('button', { name: 'Turn camera on' })).toBeVisible();

    // Someone joins with the code and hears and sees a normal call.
    const code = (await call.locator('.select-all').first().innerText()).trim();
    await joinCall(b.page, 'Bob', code);
    await expect(b.page.getByRole('button', { name: 'Browser', exact: true })).toBeVisible();
    await expect(b.page.getByRole('region', { name: 'Browser' })).toHaveCount(0);

    for (const [width, height, min] of [
      [1280, 800, 400],
      [960, 676, 280],
      [640, 420, 170],
    ] as const) {
      const name = `${String(width)}x${String(height)}`;
      await resize(a, width, height);
      await checkLayout(a, `${name}-browser`, min);

      await a.page.getByRole('button', { name: /^Show participants/ }).click();
      await checkLayout(a, `${name}-people`, min);
      await a.page.getByRole('button', { name: 'Hide participants' }).click();

      await a.page.getByRole('button', { name: 'Lock view' }).click();
      await checkLayout(a, `${name}-locked`, min);
      await a.page.getByRole('button', { name: 'Unlock view' }).click();

      // A dialog is never under the website.
      await a.page.getByRole('button', { name: /^Settings/ }).click();
      await expect(a.page.getByRole('dialog')).toBeVisible();
      await expect.poll(async () => (await site(a))?.visible).toBe(false);
      await a.page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
      await expect.poll(async () => (await site(a))?.visible).toBe(true);
    }

    // Switching the layout quickly, many times, never leaves the website hidden or misplaced.
    await a.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => !w.getParentWindow())!
        .setSize(960, 676),
    );
    for (let i = 0; i < 15; i++) {
      await a.page.getByRole('button', { name: /^Show participants/ }).click();
      if (i % 3 === 0) await checkLayout(a, 'switching-people', 280);
      await a.page.getByRole('button', { name: 'Hide participants' }).click();
      if (i % 3 === 1) await checkLayout(a, 'switching-side', 280);
    }

    // The microphone key still works while the website has the keyboard.
    const mic = a.page.getByRole('button', { name: /Turn microphone (on|off)/ });
    const before = await mic.getAttribute('aria-label');
    await a.app.evaluate(({ BrowserWindow, WebContentsView }) => {
      const win = BrowserWindow.getAllWindows().find((w) => !w.getParentWindow())!;
      for (const child of win.contentView.children) {
        if (!(child instanceof WebContentsView) || child.webContents === win.webContents) continue;
        child.webContents.focus();
        child.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'D', modifiers: ['control'] });
        child.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'D', modifiers: ['control'] });
      }
    });
    await expect(mic).not.toHaveAttribute('aria-label', before!);

    // Back to the call, then leave: nothing of the website stays.
    await showBar(a);
    await a.page.getByRole('button', { name: 'Back to call view' }).click();
    await expect(a.page.getByRole('region', { name: 'Browser' })).toHaveCount(0);
    await expect.poll(() => site(a)).toBeNull();

    await a.page.getByRole('button', { name: 'Browser', exact: true }).click();
    await expect.poll(async () => (await site(a))?.visible).toBe(true);
    await a.page.getByRole('button', { name: 'Leave' }).click();
    await expect(a.page.getByRole('button', { name: 'Create room' })).toBeVisible();
    await expect.poll(() => site(a)).toBeNull();
  } finally {
    await Promise.all([a.app.close(), b.app.close()]);
  }
});

test('captions, the hiding address bar and full window at every size', async () => {
  test.setTimeout(150_000);
  mkdirSync(outDir, { recursive: true });
  await cleanLocalDatabase();
  const a = await launchClient({ prepareUserData: settings() });
  const { page } = a;
  const bar = page.getByTestId('browser-bar');
  const siteRect = async () => (await site(a))!.bounds;
  try {
    await fakeEngine(a);
    await registerAccount(page, 'Alice');
    await openBrowserCall(page);
    await expect(page.getByTestId('browser-box')).toBeVisible({ timeout: 20_000 });
    // The captions are over the website.
    await expect.poll(async () => (await captionView(a))?.text).toContain('smallest window size');

    for (const [width, height] of [
      [1280, 800],
      [960, 676],
      [640, 420],
    ] as const) {
      const name = `captions-${String(width)}`;
      await resize(a, width, height);
      await showBar(a);
      const withBar = (await siteRect()).height;
      await moveOverSite(a, 120);
      await expect(bar).toHaveAttribute('data-shown', 'false', { timeout: 5000 });
      await checkLayout(a, `${name}-bar-hidden`, height - 210);
      expect((await siteRect()).height, `${name}: the website gets the bar's room`).toBeGreaterThan(
        withBar + 20,
      );

      // The captions lie on the website, complete and see-through.
      await say(a, 'so the next step is to compare both designs and pick the one that is faster');
      await say(a, 'and a short one', false);
      await expect.poll(async () => (await captionView(a))?.text).toContain('a short one');
      await page.waitForTimeout(200);
      const shown = (await captionView(a))!;
      const website = await siteRect();
      expect(shown.fits, `${name}: captions fit their view`).toBe(true);
      expect(shown.clear).toBe('rgba(0, 0, 0, 0)rgba(0, 0, 0, 0)');
      expect(shown.bounds.y).toBeGreaterThan(website.y + website.height / 2);
      expect(shown.bounds.y + shown.bounds.height).toBeLessThanOrEqual(website.y + website.height);
      expect(shown.bounds.x).toBeGreaterThanOrEqual(website.x);
      expect(shown.bounds.x + shown.bounds.width).toBeLessThanOrEqual(website.x + website.width);
      await picture(a, `${name}-bar-hidden`);

      // Hovering at the top brings the bar back.
      await moveOverSite(a, 1);
      await expect(bar).toHaveAttribute('data-shown', 'true');
      await checkLayout(a, `${name}-bar`, height - 260);

      // Full window: everything below the title bar, captions included.
      await showBar(a);
      await bar.getByRole('button', { name: 'Full window' }).click();
      await moveOverSite(a, 120);
      await expect(bar).toHaveAttribute('data-shown', 'false', { timeout: 5000 });
      await say(a, 'full window with captions');
      await expect.poll(async () => (await captionView(a))?.text).toContain('full window with');
      await checkFills(a, `${name}-full-window`);
      // Its address bar is hidden, so the title bar says which website this is.
      await expect(page.getByTestId('website-host')).toHaveText(/^Not secure - 127\.0\.0\.1:\d+$/);
      // The call buttons come from the bottom edge, and go again.
      const leave = page.getByRole('button', { name: 'Leave' });
      await expect(leave).toBeHidden();
      await moveOverSite(a, (await siteRect()).height - 2);
      await expect(leave).toBeVisible();
      await picture(a, `${name}-full-window-buttons`);
      await moveOverSite(a, 120);
      await expect(leave).toBeHidden({ timeout: 5000 });
      // Locked in full window: only the website. No bar comes back, and Escape is the way out,
      // also while the website has the keyboard.
      const titleBar = page.locator('.titlebar-nodrag');
      await titleBar.getByRole('button', { name: 'Lock view' }).click();
      await moveOverSite(a, 80);
      await moveOverSite(a, 1);
      await page.waitForTimeout(400);
      await expect(bar).toBeHidden();
      await expect(leave).toBeHidden();
      await expect(page.getByRole('button', { name: 'Close window' })).toHaveCount(0);
      await expect(page.getByTestId('bare-status')).not.toContainText('unlock', { timeout: 8000 });
      await checkFills(a, `${name}-full-window-locked`);
      expect((await siteRect()).y, 'only the thin live row is above it').toBeLessThanOrEqual(26);
      await pressInSite(a, 'Escape');
      await expect(titleBar.getByRole('button', { name: 'Lock view' })).toBeVisible();
      await titleBar.getByRole('button', { name: 'Exit full window' }).click();
      await expect(page.getByRole('button', { name: 'Leave' })).toBeVisible();

      // Locked: the bar never comes back, and the way out is in the title bar.
      await page.getByRole('button', { name: 'Lock view' }).click();
      await expect(bar).toBeHidden();
      await moveOverSite(a, 80);
      await moveOverSite(a, 1);
      await page.waitForTimeout(400);
      await expect(bar).toBeHidden();
      await say(a, 'locked with captions');
      await expect.poll(async () => (await captionView(a))?.text).toContain('locked with');
      await checkFills(a, `${name}-locked`);
      await page.getByRole('button', { name: 'Unlock view' }).click();

      // A dialog is above both.
      await say(a, 'behind a dialog');
      await page.getByRole('button', { name: /^Settings/ }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect.poll(async () => (await site(a))?.visible).toBe(false);
      await expect.poll(() => captionView(a)).toBeNull();
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
      await expect.poll(async () => (await site(a))?.visible).toBe(true);
    }

    // Quiet for a while: the captions go.
    await expect.poll(() => captionView(a), { timeout: 12_000 }).toBeNull();
  } finally {
    await a.app.close();
  }
});

/** The website takes all the room below the title bar, and the title bar's parts do not collide. */
async function checkFills(client: Client, label: string): Promise<void> {
  const { page } = client;
  await expect
    .poll(async () => {
      const rect = (await site(client))!.bounds;
      const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
      return (
        rect.width >= size.width - 32 && rect.y <= 60 && rect.y + rect.height >= size.height - 16
      );
    })
    .toBe(true);
  const top = (await site(client))!.bounds.y;
  const parts = await page.evaluate(() =>
    [...document.querySelectorAll('button, [data-testid="locked-pill"]')]
      .filter((el) => !el.closest('.sr-only'))
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ el, r }) => r.width > 0 && r.top < 36 && el.checkVisibility())
      .filter(({ el }) => !el.parentElement?.closest('[data-testid="locked-pill"]'))
      .map(({ el, r }) => ({
        name: el.getAttribute('aria-label') ?? el.textContent ?? 'pill',
        rect: { x: r.x, y: r.y, width: r.width, height: r.height },
      })),
  );
  for (const [i, one] of parts.entries()) {
    expect(
      one.rect.y + one.rect.height,
      `${label}: ${one.name} is above the website`,
    ).toBeLessThanOrEqual(top + 1);
    for (const other of parts.slice(i + 1)) {
      expect(crosses(one.rect, other.rect), `${label}: ${one.name} over ${other.name}`).toBe(false);
    }
  }
  await picture(client, label);
}

test('the ChatGPT button asks first and says what it is doing', async () => {
  mkdirSync(outDir, { recursive: true });
  await cleanLocalDatabase();
  const a = await launchClient({ prepareUserData: settings() });
  const { page } = a;
  try {
    await fakeEngine(a);
    await registerAccount(page, 'Alice');
    await openBrowserCall(page);
    await expect(page.getByTestId('browser-box')).toBeVisible({ timeout: 20_000 });
    await resize(a, 640, 420);
    const control = page.getByRole('button', { name: 'Captions to ChatGPT', exact: true });
    const mode = () =>
      page.evaluate(async () => (await window.hostbridge.browser.getState()).pasteMode);

    // The notice comes first: cancel changes nothing.
    await showBar(a);
    await control.click();
    const notice = page.getByRole('alertdialog', { name: 'Send captions to ChatGPT?' });
    await expect(notice).toBeVisible();
    await picture(a, 'paste-640-notice');
    await notice.getByRole('button', { name: 'Cancel' }).click();
    expect(await mode()).toBe('off');
    await showBar(a);
    await control.click();
    await notice.getByRole('button', { name: 'Turn on' }).click();
    await expect.poll(mode).toBe('send');
    await checkLayout(a, 'paste-640-on', 160);

    // Another website: said in a row of its own, not over the website.
    const other = createServer((_request, response) => response.end('<title>x</title>other'));
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
    const otherUrl = `http://127.0.0.1:${String((other.address() as AddressInfo).port)}/`;
    await page.evaluate((url) => window.hostbridge.browser.navigate(url), otherUrl);
    await expect(page.getByTestId('chat-paste-status')).toHaveText('Works only on chatgpt.com');
    await checkLayout(a, 'paste-640-elsewhere', 130);
    other.close();

    // Settings has no second switch for it: only what gets captions.
    await page
      .getByRole('button', { name: /^Settings/ })
      .first()
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^Captions/ })
      .click();
    await expect(page.getByRole('button', { name: 'Others: Microphone' })).toBeVisible();
    await expect(page.getByRole('switch', { name: /ChatGPT/ })).toHaveCount(0);
    await picture(a, 'paste-640-settings');
  } finally {
    await a.app.close();
  }
});

test('the home page and the captions of a normal call', async () => {
  mkdirSync(outDir, { recursive: true });
  await cleanLocalDatabase();
  const local = process.env['HOSTBRIDGE_BROWSER_HOME']!;
  delete process.env['HOSTBRIDGE_BROWSER_HOME'];
  const a = await launchClient({ prepareUserData: settings() });
  process.env['HOSTBRIDGE_BROWSER_HOME'] = local;
  const { page } = a;
  try {
    await fakeEngine(a);
    await registerAccount(page, 'Alice');
    await openBrowserCall(page);
    const home = page.getByTestId('browser-home');
    await expect(home).toBeVisible({ timeout: 20_000 });
    for (const [width, height] of [
      [1280, 800],
      [640, 420],
    ] as const) {
      await resize(a, width, height);
      await say(a, 'captions are here on the home page too');
      const boxes = [];
      for (const label of ['ChatGPT', 'YouTube', 'Claude']) {
        const button = home.getByRole('button', { name: label });
        await expect(button).toBeInViewport({ ratio: 1 });
        boxes.push((await button.boundingBox())!);
      }
      const field = home.getByRole('textbox', { name: 'Search or type a web address' });
      await expect(field).toBeInViewport({ ratio: 1 });
      const captionBox = await page.getByTestId('captions').boundingBox();
      expect
        .soft(
          [...boxes, (await field.boundingBox())!].filter((r) => crosses(r, captionBox!)).length,
          `${String(width)}: captions over the search or favourites`,
        )
        .toBe(0);
      await picture(a, `home-${String(width)}`);
    }
    // Typing an address opens it; the Home button comes back here and Back returns to the site.
    await home.getByRole('textbox').fill(local);
    await page.keyboard.press('Enter');
    await expect(home).toHaveCount(0);
    await expect.poll(async () => (await site(a))?.visible).toBe(true);
    await showBar(a);
    await page.getByRole('button', { name: 'Home page' }).click();
    await expect(home).toBeVisible();
    await expect.poll(async () => (await site(a))?.visible).toBe(false);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect.poll(async () => (await site(a))?.visible).toBe(true);

    // The normal call view: captions over the picture, no panel, and pinch zoom on the video.
    await showBar(a);
    await page.getByRole('button', { name: 'Back to call view' }).click();
    await page.getByRole('button', { name: 'Turn camera on' }).click();
    await resize(a, 960, 676);
    await expect(page.locator('figure video').first()).toBeVisible();
    await say(a, 'captions over the picture in a normal call');
    await expect(page.getByTestId('captions')).toContainText('in a normal call');
    await expect(page.getByRole('region', { name: 'Captions' })).toHaveCount(0);
    await picture(a, 'call-captions');

    const tile = page.locator('figure').first();
    const r = (await tile.boundingBox())!;
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 3);
    await page.keyboard.down('Control');
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -60);
    await page.keyboard.up('Control');
    const reset = page.getByRole('button', { name: /^Reset zoom/ });
    await expect(reset).toBeVisible();
    await say(a, 'zoomed in on the video');
    await picture(a, 'call-zoomed');
    const scale = () =>
      page
        .locator('figure video')
        .first()
        .evaluate((el) => new DOMMatrix(getComputedStyle(el.parentElement!).transform).a);
    expect(await scale()).toBeGreaterThan(1.2);
    await reset.click();
    await expect.poll(scale).toBe(1);

    // Full window and locked keep the captions.
    await tile.hover();
    await page.getByRole('button', { name: 'Full window' }).click();
    await say(a, 'full window video');
    await expect(page.getByTestId('captions')).toContainText('full window video');
    await picture(a, 'call-full-window');
  } finally {
    await a.app.close();
  }
});

test('the browser and the subtitles in windows of their own, each by its own button', async () => {
  test.setTimeout(120_000);
  mkdirSync(outDir, { recursive: true });
  await cleanLocalDatabase();
  const a = await launchClient({ prepareUserData: settings() });
  const { page } = a;
  /** One of the two extra windows, by its page. */
  const float = (part: string) =>
    a.app.evaluate(async ({ BrowserWindow, WebContentsView }, name) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes(name));
      if (!win) return null;
      const child = win.contentView.children.find(
        (view) => view instanceof WebContentsView && view.webContents !== win.webContents,
      );
      return {
        visible: win.isVisible(),
        hidden: win.isContentProtected(),
        website: child?.getVisible() ?? false,
        text: (await win.webContents.executeJavaScript('document.body.innerText')) as string,
      };
    }, part);
  try {
    await fakeEngine(a);
    await registerAccount(page, 'Alice');
    await openBrowserCall(page);
    await expect(page.getByTestId('browser-box')).toBeVisible({ timeout: 20_000 });
    await resize(a, 640, 420);

    // The button on the captions over the website, and the one in their window back.
    const press = (part: string) =>
      a.app.evaluate(
        ({ webContents }, end) =>
          webContents
            .getAllWebContents()
            .find(
              (c) => c.getURL().includes('captions.html') && c.getURL().includes('?window') === end,
            )
            ?.executeJavaScript(
              "(() => { const b = document.querySelector('button'); b?.click(); return !!b; })()",
            ) as Promise<boolean> | undefined,
        part === 'own',
      );
    await say(a, 'over the website');
    await expect(page.getByTestId('captions')).toContainText('over the website');
    await expect.poll(() => press('over')).toBe(true);
    await expect.poll(async () => (await float('captions.html?window'))?.visible).toBe(true);
    await expect.poll(() => press('own')).toBe(true);
    await expect.poll(() => float('captions.html?window')).toBeNull();

    // The button in the bar: the website leaves, the call comes back in this window.
    await showBar(a);
    await page.getByRole('button', { name: 'Open in its own window' }).click();
    await expect(page.getByTestId('browser-box')).toHaveCount(0);
    await expect(page.getByLabel('Your video, Alice')).toBeVisible();
    await expect.poll(async () => (await float('float.html'))?.website).toBe(true);
    // As the main window, which these tests start visible in screen share.
    expect(await float('float.html')).toMatchObject({ visible: true, hidden: false });
    await say(a, 'still in the main window');
    await expect(page.getByTestId('captions')).toContainText('still in the main window');

    // The button on the captions themselves.
    await page.getByRole('button', { name: 'Captions in their own window' }).click();
    await say(a, 'now on the desktop');
    await expect
      .poll(async () => (await float('captions.html?window'))?.text)
      .toContain('now on the desktop');
    expect(await float('captions.html?window')).toMatchObject({ visible: true, hidden: false });
    await page.evaluate(() => window.hostbridge.setContentProtection(true));
    for (const part of ['float.html', 'captions.html?window'])
      expect(await float(part)).toMatchObject({ visible: true, hidden: true });
    await expect(page.getByTestId('caption-row')).toHaveCount(0);
    await page.screenshot({ path: join(outDir, 'separate-windows-call-640.png') });

    // Settings > Captions has what belongs to that window, only now.
    await page.getByRole('button', { name: /^Settings/ }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^Captions/ })
      .click();
    await page.getByRole('button', { name: 'Put back' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(outDir, 'separate-windows-settings-640.png') });
    await page.keyboard.press('Escape');

    // Leaving the call takes both away.
    await page.getByRole('button', { name: 'Leave' }).click();
    await expect.poll(() => float('float.html')).toBeNull();
    await expect
      .poll(async () => (await float('captions.html?window'))?.visible ?? false)
      .toBe(false);
  } finally {
    await a.app.close();
  }
});
