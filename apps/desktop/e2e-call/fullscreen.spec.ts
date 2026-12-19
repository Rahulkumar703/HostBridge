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

  test('a maximized video fills the window below the title bar and covers the header', async () => {
    await ownerCreatesRoom(a.page, 'Alice');
    const tile = a.page.getByLabel(/^Your video, Alice/);
    await tile.hover();
    await a.page.getByRole('button', { name: 'Full window' }).click();

    const box = await tile.boundingBox();
    const viewport = await a.page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    expect(box).not.toBeNull();
    expect(Math.round(box!.x)).toBe(0);
    // The window's own title bar (36 px) stays on top so the window can always be moved and closed.
    const titleBar = 36;
    expect(Math.round(box!.y)).toBe(titleBar);
    expect(Math.round(box!.width)).toBe(viewport.w);
    expect(Math.round(box!.height)).toBe(viewport.h - titleBar);

    // The in-app header (logo, avatar, gear) is underneath the video; the title bar is above it.
    const where = await a.page.evaluate((bar) => {
      // Probe mid-width: the fixed privacy indicator pill intentionally floats at the top left.
      const under = document.elementFromPoint(innerWidth / 2, bar + 20);
      const top = document.elementFromPoint(20, 10);
      return {
        belowBarIsTile: !!under?.closest(
          'figure[aria-label^="Video of"], figure[aria-label^="Your video"]',
        ),
        aboveIsTitleBar: !!top?.closest('.titlebar-drag'),
      };
    }, titleBar);
    expect(where).toEqual({ belowBarIsTile: true, aboveIsTitleBar: true });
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
    // Locked: the call chrome is removed from view (display: none) and stays so on mouse moves.
    await expect(bar).toBeHidden();
    await a.page.mouse.move(360, 360);
    await a.page.waitForTimeout(500);
    await expect(bar).toBeHidden();

    await a.page.getByRole('button', { name: 'Unlock view' }).click();
    await a.page.mouse.move(340, 340);
    await expect(bar).toBeVisible();
    await expect.poll(opacityOf).toBe(1);
  });
});
