import { expect, test, type Page } from '@playwright/test';
import { launchClient, joinCall, ownerCreatesRoom, type Client } from './helpers';

async function startShare(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Share screen' }).dispatchEvent('click');
  const picker = page.getByRole('dialog', { name: 'Choose what to share' });
  await expect(picker).toBeVisible();
  const first = picker.locator('ul button').first();
  await expect(first, 'picker listed no screens or windows').toBeVisible({ timeout: 15_000 });
  await first.click();
  await expect(page.getByRole('button', { name: 'Stop sharing', pressed: true })).toBeVisible({
    timeout: 20_000,
  });
}

async function expectPlaying(page: Page, name: string): Promise<void> {
  const video = page.getByLabel(`Screen share of ${name}`).locator('video');
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth), { timeout: 30_000 })
    .toBeGreaterThan(0);
}

test.describe('several screen shares in one room (up to 4 app instances)', () => {
  test.setTimeout(240_000);
  let clients: Client[] = [];

  test.afterEach(async () => {
    await Promise.allSettled(clients.map((c) => c.app.close()));
    clients = [];
  });

  test('viewer picks which of two shares to watch; third share works; fourth sharer is refused', async () => {
    const [alice, bob, carol, dave] = await Promise.all([
      launchClient(),
      launchClient(),
      launchClient(),
      launchClient(),
    ]);
    clients = [alice, bob, carol, dave] as Client[];
    const code = await ownerCreatesRoom(alice!.page, 'Alice');
    for (const [c, name] of [
      [bob!, 'Bob'],
      [carol!, 'Carol'],
      [dave!, 'Dave'],
    ] as const) {
      await joinCall(c.page, name, code);
    }
    await expect(carol!.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(4, {
      timeout: 30_000,
    });

    // Two sharers.
    await startShare(alice!.page);
    await startShare(bob!.page);

    // Carol: wait for both shares to be announced, then drop any auto-watch to choose herself.
    const cp = carol!.page;
    await expect
      .poll(
        async () =>
          (await cp.getByLabel(/^Screen share of /).count()) +
          (await cp.getByRole('button', { name: /^Watch .+'s screen$/ }).count()),
        { timeout: 30_000 },
      )
      .toBe(2);
    while ((await cp.getByRole('button', { name: 'Stop watching' }).count()) > 0) {
      await cp.getByRole('button', { name: 'Stop watching' }).first().click();
    }
    await expect(cp.getByLabel(/^Screen share of /)).toHaveCount(0);
    await expect(cp.getByRole('button', { name: "Watch Alice's screen" })).toBeVisible();
    await expect(cp.getByRole('button', { name: "Watch Bob's screen" })).toBeVisible();

    // Watch only Bob: Alice stays an offer.
    await cp.getByRole('button', { name: "Watch Bob's screen" }).click();
    await expectPlaying(cp, 'Bob');
    await expect(cp.getByLabel('Screen share of Alice')).toHaveCount(0);
    await expect(cp.getByRole('button', { name: "Watch Alice's screen" })).toBeVisible();

    // Watch both (the limit is two).
    await cp.getByRole('button', { name: "Watch Alice's screen" }).click();
    await expectPlaying(cp, 'Alice');
    await expectPlaying(cp, 'Bob');
    await expect(cp.getByRole('button', { name: 'Stop watching' })).toHaveCount(2);

    // Third sharer works; clicking it at the limit swaps out the one watched longest (Bob).
    await startShare(dave!.page);
    await expect(cp.getByRole('button', { name: "Watch Dave's screen" })).toBeVisible({
      timeout: 30_000,
    });
    // Wake the call controls first and let the layout settle: while they are idle the stage uses
    // the space under the tiles, and the first movement gives it back (a click that races that
    // layout change lands on nothing).
    await cp.mouse.move(400, 300);
    await expect(cp.getByRole('toolbar', { name: 'Call controls' })).toHaveCSS(
      'pointer-events',
      'auto',
    );
    await expect(cp.getByTestId('video-row')).toHaveClass(/pb-24/);
    await cp.getByRole('button', { name: "Watch Dave's screen" }).click();
    await expectPlaying(cp, 'Dave');
    await expect(cp.getByLabel('Screen share of Bob')).toHaveCount(0);
    await expect(cp.getByLabel('Screen share of Alice')).toBeVisible();
    await expect(cp.getByRole('button', { name: 'Stop watching' })).toHaveCount(2);

    // Fourth sharer (Carol) must not end up sharing: refused by the client or revoked by the server.
    await cp.getByRole('button', { name: 'Share screen' }).dispatchEvent('click');
    const picker = cp.getByRole('dialog', { name: 'Choose what to share' });
    // The picker opens a moment after the click; wait for it (or for an immediate refusal).
    await expect(
      picker.or(cp.getByRole('alert').filter({ hasText: /Three people/ })).first(),
    ).toBeVisible({
      timeout: 15_000,
    });
    if (await picker.isVisible()) {
      await picker.locator('ul button').first().click();
    }
    // Generous window: server enforcement arrives through the LiveKit webhook.
    const sharingBtn = cp.getByRole('button', { name: 'Stop sharing', pressed: true });
    await expect
      .poll(
        async () => {
          const sharing = await sharingBtn.count();
          const alerts = await cp.getByRole('alert').allInnerTexts();
          return { sharing, refused: alerts.some((t) => /Three people|Could not start/.test(t)) };
        },
        { timeout: 45_000, intervals: [1000] },
      )
      .toMatchObject({ refused: true });
    await expect(sharingBtn).toHaveCount(0, { timeout: 30_000 });

    for (const c of clients) {
      expect(c.consoleErrors.filter((t) => /Content Security Policy/i.test(t))).toEqual([]);
    }
  });
});
