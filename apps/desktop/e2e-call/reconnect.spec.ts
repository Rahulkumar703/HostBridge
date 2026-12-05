import { expect, test } from '@playwright/test';
import { launchClient, joinCall, ownerCreatesRoom, type Client } from './helpers';

test.describe('losing the connection during a call', () => {
  let a: Client;
  let b: Client;

  test.beforeEach(async () => {
    a = await launchClient();
    b = await launchClient();
  });

  test.afterEach(async () => {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  });

  test('the person who lost it sees "Connecting…" and the call recovers when the network is back', async () => {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);

    // Cut Alice's network (the browser level: signaling and fetches stop).
    await a.app.context().setOffline(true);
    await expect(a.page.getByText('Connecting…', { exact: true })).toBeVisible({ timeout: 45_000 });
    await expect(
      a.page.getByRole('status').filter({ hasText: 'Connection lost. Reconnecting…' }),
    ).toBeVisible();
    // How soon the SERVER calls Alice "lost" (what makes Bob see her blurred) depends on its
    // media timeout, which this offline simulation does not trigger reliably. That display is
    // covered by App.test.tsx; here only Alice's own side and the recovery are checked.

    // Network back: the call recovers on both sides.
    await a.app.context().setOffline(false);
    await expect(a.page.getByText('Connecting…', { exact: true })).toBeHidden({ timeout: 60_000 });
    await expect(
      b.page.getByLabel('Video of Alice').getByText('Reconnecting…', { exact: true }),
    ).toBeHidden({
      timeout: 60_000,
    });
  });
});
