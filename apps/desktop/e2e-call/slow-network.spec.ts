import { expect, test } from '@playwright/test';
import { launchClient, joinCall, mediaStats, ownerCreatesRoom, type Client } from './helpers';

// Opt-in: slow-network behavior of the app's own HTTP and signaling traffic (token request,
// LiveKit signaling). Chromium's network emulation does not shape WebRTC media (UDP), so this
// does NOT prove call quality on a poor link; that needs an OS-level tool (see
// docs/testing/SLOW_NETWORK_CHECKS.md). Run with HOSTBRIDGE_SLOW=1.
test.skip(process.env['HOSTBRIDGE_SLOW'] !== '1', 'Set HOSTBRIDGE_SLOW=1');

test.describe('poor network, app traffic only', () => {
  let a: Client;
  let b: Client;

  test.beforeEach(async () => {
    a = await launchClient();
    b = await launchClient();
  });

  test.afterEach(async () => {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  });

  test('joining over a slow, high-latency link still works within a bounded time', async () => {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    const cdp = await b.app.context().newCDPSession(b.page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 800, // ms added to every request
      downloadThroughput: 50 * 1024, // bytes per second (about 400 kbit/s)
      uploadThroughput: 20 * 1024,
    });

    const started = Date.now();
    await joinCall(b.page, 'Bob', code);
    expect(Date.now() - started).toBeLessThan(45_000);
    await expect(b.page.getByLabel('Video of Alice')).toBeVisible({ timeout: 45_000 });
  });

  test('a flapping link (offline and back, three times) ends with a working call', async () => {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);

    for (let i = 0; i < 3; i++) {
      await a.app.context().setOffline(true);
      await a.page.waitForTimeout(4_000);
      await a.app.context().setOffline(false);
      await a.page.waitForTimeout(6_000);
    }

    await expect(a.page.getByText('Connecting…', { exact: true })).toBeHidden({ timeout: 60_000 });
    await expect(a.page.getByRole('alert')).toHaveCount(0);
    const before = (await mediaStats(b.page)).audioBytes;
    await expect
      .poll(async () => (await mediaStats(b.page)).audioBytes, { timeout: 20_000 })
      .toBeGreaterThan(before);
  });
});
