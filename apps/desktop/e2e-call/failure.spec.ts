import { expect, test, type Page } from '@playwright/test';
import { joinCall, launchClient, mediaStats, ownerCreatesRoom, type Client } from './helpers';

// Failure scenarios (M4, AUDIT_FIX_PLAN batch 7). Each test states what the user should see and
// how the app should recover. A failing test here is a product finding, not a test to weaken.
const API = `${process.env['HOSTBRIDGE_E2E_API'] ?? 'http://127.0.0.1:8787'}/**`;

test.describe('failure scenarios', () => {
  let a: Client;
  let b: Client;

  test.beforeEach(async () => {
    a = await launchClient();
    b = await launchClient();
  });
  test.afterEach(async () => {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  });

  async function twoInCall(): Promise<string> {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);
    return code;
  }

  test('renderer crash during a call: the window recovers to a usable screen', async () => {
    await twoInCall();
    const before = await a.app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0]!.webContents;
      return { url: wc.getURL() };
    });
    await a.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]!.webContents.forcefullyCrashRenderer();
    });
    // What the user sees: after 10 s, does the window show any page content again?
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    const shown = await a.app.evaluate(async ({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0]!.webContents;
      const text = await Promise.race([
        (wc.executeJavaScript('document.body.innerText.length') as Promise<number>).catch(() => -2),
        new Promise<number>((resolve) => setTimeout(() => resolve(-1), 3000)),
      ]);
      return { crashed: wc.isCrashed(), textLength: text, url: wc.getURL() };
    });
    console.log('CRASH-STATE ' + JSON.stringify(shown));
    expect(shown.textLength, 'blank window: the renderer never came back').toBeGreaterThan(0);
    // The Playwright page handle stays marked "crashed" after the renderer is replaced, so read
    // what the user sees through the main process instead.
    const heading = await a.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.webContents.executeJavaScript(
        "[...document.querySelectorAll('h1,h2')].map((h) => h.textContent).join('|')",
      ),
    );
    expect(String(heading), 'the join screen is shown again').toContain('HostBridge');
    expect(
      await a.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.webContents.getURL(),
      ),
    ).toBe(before.url);
  });

  test('API down at join: clear message within a bounded time, then recovery', async () => {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    let tokenRequests = 0;
    await b.page.route(API, (route) => {
      if (route.request().url().includes('/token')) tokenRequests++;
      return route.abort('connectionrefused');
    });
    await b.page.getByLabel('Your name').fill('Bob');
    await b.page.getByLabel('Room code').fill(code);
    const started = Date.now();
    await b.page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(b.page.getByText(/Could not reach the HostBridge service/).first()).toBeVisible({
      timeout: 30_000,
    });
    const seconds = (Date.now() - started) / 1000;
    console.log(
      `API-DOWN-JOIN message after ${seconds.toFixed(1)} s, ${tokenRequests} token requests`,
    );
    expect(tokenRequests).toBeGreaterThan(1); // it retried
    expect(tokenRequests).toBeLessThanOrEqual(3); // and stopped (FR-16: 1 + 2 retries)
    expect(seconds).toBeLessThan(25);
    expect(await b.page.getByRole('region', { name: 'Call' }).count()).toBe(0);

    // Service back: the same screen joins without restarting the app.
    await b.page.unroute(API);
    await b.page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(b.page.getByRole('region', { name: 'Call' })).toBeVisible({ timeout: 20_000 });
  });

  test('API down while in a call: the call keeps running and nothing crashes', async () => {
    await twoInCall();
    await b.page.route(API, (route) => route.abort('connectionrefused'));
    await a.page.route(API, (route) => route.abort('connectionrefused'));
    const first = await mediaStats(a.page);
    await a.page.waitForTimeout(6000);
    const second = await mediaStats(a.page);
    // Media goes to LiveKit, not the API (architecture rule): audio keeps flowing.
    expect(second.audioBytes).toBeGreaterThan(first.audioBytes);
    await expect(a.page.getByRole('region', { name: 'Call' })).toBeVisible();
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);
    await expect(a.page.getByText('Connecting…', { exact: true })).toHaveCount(0);
    await a.page.unroute(API);
    await b.page.unroute(API);
    // Leaving still works with the API down or back.
    await a.page.getByRole('button', { name: 'Leave' }).dispatchEvent('click');
    await expect(a.page.getByRole('region', { name: 'Call' })).toBeHidden({ timeout: 10_000 });
  });

  test('device unplug: a message is shown and the call continues', async () => {
    await twoInCall();
    const end = (page: Page, kind: 'audio' | 'video') =>
      page.evaluate((k) => {
        const w = window as unknown as { __tracks: MediaStreamTrack[] };
        const track = w.__tracks.filter((t) => t.kind === k && t.readyState === 'live').at(-1)!;
        track.stop(); // a real unplug ends the track; stop() does not fire "ended", so fire it
        track.dispatchEvent(new Event('ended'));
        navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
      }, kind);

    await end(a.page, 'audio');
    await expect(a.page.getByText(/Your microphone stopped working/)).toBeVisible({
      timeout: 10_000,
    });
    // Call continues: still in the room, still two tiles, still connected, the other side stays.
    await expect(a.page.getByRole('region', { name: 'Call' })).toBeVisible();
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);
    await expect(b.page.getByLabel('Video of Alice')).toBeVisible();

    await end(a.page, 'video');
    await expect(a.page.getByText(/Your camera stopped working/)).toBeVisible({ timeout: 10_000 });
    await expect(a.page.getByRole('region', { name: 'Call' })).toBeVisible();
    await expect(b.page.getByLabel('Video of Alice')).toBeVisible();
    expect(a.consoleErrors.filter((e) => /uncaught|unhandled/i.test(e))).toEqual([]);
  });

  test('expired access token: create room refreshes through main and succeeds', async () => {
    await ownerCreatesRoom(a.page, 'Alice'); // signs in, then leaves, then we jump the clock
    await a.page.getByRole('button', { name: 'Leave' }).click();
    await expect(a.page.getByRole('button', { name: 'Create room' })).toBeVisible({
      timeout: 15_000,
    });
    // Reload with a controllable clock. The saved sign-in (main process) restores the session.
    await a.page.clock.install({ time: Date.now() });
    await a.page.reload();
    await expect(a.page.getByLabel('Signed in as Alice')).toBeVisible({ timeout: 20_000 });

    let authorization = '';
    await a.page.route('**/rooms', (route) => {
      if (route.request().method() === 'POST') {
        authorization = route.request().headers()['authorization'] ?? '';
      }
      return route.continue();
    });
    // 20 minutes later: the 15 minute access token is expired by the page's clock.
    await a.page.clock.setSystemTime(Date.now() + 20 * 60 * 1000);
    const clickedAt = Date.now();
    await a.page.getByRole('button', { name: 'Create room' }).click();
    await expect(a.page.getByRole('region', { name: 'Call' })).toBeVisible({ timeout: 20_000 });
    const jwt = authorization.replace(/^Bearer /, '').split('.')[1] ?? '';
    const iat = (JSON.parse(Buffer.from(jwt, 'base64url').toString()) as { iat: number }).iat;
    // The token used was issued after the click: main refreshed it.
    expect(iat * 1000).toBeGreaterThanOrEqual(clickedAt - 2000);
  });
});
