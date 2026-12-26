import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom } from './helpers';

// At the minimum window size the floating room-code pill must not cover any tile name label.
// Opt-in screenshots. Run: HOSTBRIDGE_SCREENSHOTS=1 pnpm exec playwright test -c playwright.call.config.ts label-overlap
test.skip(process.env['HOSTBRIDGE_SCREENSHOTS'] !== '1', 'Set HOSTBRIDGE_SCREENSHOTS=1');

const outDir = join(__dirname, '..', 'test-results-call', 'screens');

test('no name label is covered by the room-code pill at 640x420', async () => {
  test.setTimeout(120_000);
  mkdirSync(outDir, { recursive: true });
  const a = await launchClient();
  const b = await launchClient();
  try {
    await a.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(640, 420),
    );
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);
    await a.page.mouse.move(300, 200); // wakes the floating pill
    await a.page.waitForTimeout(500);
    await a.page.screenshot({ path: join(outDir, 'label-1-640x420.png') });

    const timer = await a.page.getByRole('timer').boundingBox();
    const privacy = await a.page
      .getByRole('button', { name: /screen share\. Open privacy/ })
      .boundingBox();
    expect(timer).not.toBeNull();
    expect(privacy).not.toBeNull();
    expect(timer!.x + timer!.width <= privacy!.x || privacy!.x + privacy!.width <= timer!.x).toBe(
      true,
    );
    const timerFits = await a.page
      .getByRole('timer')
      .evaluate((el) => el.scrollWidth <= el.clientWidth);
    expect(timerFits, 'timer text is cut off').toBe(true);

    const pill = await a.page.locator('p.pill-glass', { hasText: 'Room code' }).boundingBox();
    expect(pill).not.toBeNull();
    for (const caption of await a.page.locator('figcaption').all()) {
      const box = await caption.boundingBox();
      expect(box).not.toBeNull();
      const overlaps =
        box!.x < pill!.x + pill!.width &&
        box!.x + box!.width > pill!.x &&
        box!.y < pill!.y + pill!.height &&
        box!.y + box!.height > pill!.y;
      expect(overlaps, `label ${await caption.innerText()} is covered`).toBe(false);
    }
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});
