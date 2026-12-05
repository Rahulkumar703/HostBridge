import { expect, test, type Locator } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom } from './helpers';

// Tiles keep a video shape (16:9) when the window is small and a sidebar is open. Needs the services.
async function ratio(tile: Locator): Promise<number> {
  const box = await tile.boundingBox();
  if (!box) throw new Error('tile has no box');
  return box.width / box.height;
}

for (const [width, height] of [
  [640, 420],
  [960, 676],
] as const) {
  test(`tiles keep 16:9 with the sidebar open at ${width}x${height}`, async () => {
    test.setTimeout(120_000);
    const a = await launchClient();
    const b = await launchClient();
    try {
      await a.app.evaluate(
        ({ BrowserWindow }, [w, h]) =>
          BrowserWindow.getAllWindows()[0]?.setSize(w as number, h as number),
        [width, height],
      );
      const code = await ownerCreatesRoom(a.page, 'Alice');
      await joinCall(b.page, 'Bob', code);
      await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);
      const expected = 16 / 9;
      const near = (value: number) => expect(Math.abs(value / expected - 1)).toBeLessThan(0.05);
      const bob = a.page.locator('figure[aria-label="Video of Bob"]');

      near(await ratio(bob)); // grid, no sidebar
      for (const name of ['Chat', /^Show participants/] as const) {
        await a.page.getByRole('button', { name }).click();
        await a.page.waitForTimeout(400);
        near(await ratio(bob.first())); // grid with the sidebar open
      }
      await a.page.getByRole('button', { name: 'Pin Bob' }).first().click();
      await a.page.waitForTimeout(400);
      const pinned = a.page.getByLabel('Pinned person').locator('figure').first();
      const pinnedRatio = await ratio(pinned);
      near(pinnedRatio);
      const small = a.page
        .getByRole('complementary', { name: 'Participants' })
        .locator('figure')
        .first();
      near(await ratio(small));
      const side = await a.page.getByRole('complementary', { name: 'Participants' }).boundingBox();
      console.log(
        `${width}x${height}: pinned ${pinnedRatio.toFixed(3)}, sidebar width ${side?.width}`,
      );
    } finally {
      await Promise.allSettled([a.app.close(), b.app.close()]);
    }
  });
}
