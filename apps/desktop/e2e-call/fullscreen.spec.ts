import { expect, test } from '@playwright/test';
import { launchClient, ownerCreatesRoom, type Client } from './helpers';

test.describe('call layout in the real app', () => {
  let a: Client;

  test.beforeEach(async () => {
    a = await launchClient();
  });
  test.afterEach(async () => {
    await a.app.close();
  });

  test('a maximized video is exactly the window size and covers the header', async () => {
    await ownerCreatesRoom(a.page, 'Alice');
    const tile = a.page.getByLabel(/^Video of Alice/);
    await tile.hover();
    await a.page.getByRole('button', { name: 'Full window' }).click();

    const box = await tile.boundingBox();
    const viewport = await a.page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    expect(box).not.toBeNull();
    expect(Math.round(box!.x)).toBe(0);
    expect(Math.round(box!.y)).toBe(0);
    expect(Math.round(box!.width)).toBe(viewport.w);
    expect(Math.round(box!.height)).toBe(viewport.h);

    // The header (logo, avatar, gear) is underneath: the top-left point belongs to the video tile.
    const topIsTile = await a.page.evaluate(() => {
      const el = document.elementFromPoint(20, 20);
      return !!el?.closest('figure[aria-label^="Video of"]');
    });
    expect(topIsTile).toBe(true);
    // No page scrollbar or overflow.
    const overflow = await a.page.evaluate(
      () =>
        document.documentElement.scrollHeight > innerHeight ||
        document.documentElement.scrollWidth > innerWidth,
    );
    expect(overflow).toBe(false);

    await a.page.keyboard.press('Escape');
    await expect(a.page.getByRole('button', { name: 'Full window' })).toBeAttached();
  });

  test('locking the view keeps the buttons hidden when the mouse moves', async () => {
    await ownerCreatesRoom(a.page, 'Alice');
    const bar = a.page.getByRole('button', { name: 'Leave' });
    await a.page.getByRole('button', { name: 'Lock view' }).click();
    await a.page.mouse.move(300, 300);
    await a.page.mouse.move(320, 320);
    // Locked: the bar fades out and stays out while the mouse moves.
    const opacityOf = () =>
      bar.evaluate((el) => {
        let node: Element | null = el;
        let o = 1;
        while (node) {
          o *= Number(getComputedStyle(node).opacity);
          node = node.parentElement;
        }
        return o;
      });
    await expect.poll(opacityOf).toBe(0);
    await a.page.mouse.move(360, 360);
    await a.page.waitForTimeout(500);
    expect(await opacityOf()).toBe(0);

    await a.page.getByRole('button', { name: 'Unlock view' }).click();
    await a.page.mouse.move(340, 340);
    await expect.poll(opacityOf).toBe(1);
  });
});
