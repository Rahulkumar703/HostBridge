import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom } from './helpers';

// Takes screenshots of the real screens for design review (`/ui-review`). Opt-in.
// Run: HOSTBRIDGE_SCREENSHOTS=1 pnpm exec playwright test -c apps/desktop/playwright.call.config.ts screenshots
test.skip(process.env['HOSTBRIDGE_SCREENSHOTS'] !== '1', 'Set HOSTBRIDGE_SCREENSHOTS=1');

const outDir = join(__dirname, '..', 'test-results-call', 'screens');

test('screenshots of the join screen and the call screen', async () => {
  test.setTimeout(120_000);
  mkdirSync(outDir, { recursive: true });
  const a = await launchClient();
  const b = await launchClient();
  try {
    // Join screen, default size, empty.
    await a.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(960, 640),
    );
    await a.page.waitForTimeout(500);
    await a.page.screenshot({ path: join(outDir, '1-join-empty.png') });

    // Join screen, invalid code typed, smallest window size.
    await a.page.getByLabel('Your name').fill('Alice');
    await a.page.getByLabel('Room code').fill('0123');
    await a.page.getByLabel('Room code').blur();
    await a.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(640, 420),
    );
    await a.page.waitForTimeout(400);
    await a.page.screenshot({ path: join(outDir, '2-join-invalid-min-size.png') });
    await a.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(960, 640),
    );

    // Call screen with two people.
    await a.page.getByLabel('Room code').fill('');
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);
    const video = a.page.getByLabel('Video of Bob').locator('video');
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth), { timeout: 20_000 })
      .toBeGreaterThan(0);
    await a.page.waitForTimeout(800);
    await a.page.screenshot({ path: join(outDir, '3-call-two-people.png') });

    // Call screen with the camera off.
    await a.page.getByRole('button', { name: 'Turn camera off' }).click();
    await expect(a.page.getByRole('button', { name: 'Turn camera on' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await a.page.waitForTimeout(400);
    await a.page.screenshot({ path: join(outDir, '4-call-camera-off.png') });
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});
