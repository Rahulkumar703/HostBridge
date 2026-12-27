import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchClient, ownerCreatesRoom, type Client } from './helpers';

const outDir = join(__dirname, '..', 'test-results-call', 'fullscreen');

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

    // Full window still has its controls: the mouse brings the call buttons and the tile's own.
    await a.page.mouse.move(300, 200);
    await a.page.mouse.move(320, 220);
    const leave = a.page.getByRole('button', { name: 'Leave' });
    await expect(leave).toBeVisible();
    await expect(a.page.getByRole('button', { name: 'Exit full window' })).toBeVisible();
    expect(
      await leave.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }),
      'the call buttons are above the full view',
    ).toBe(true);

    await a.page.keyboard.press('Escape');
    await expect(a.page.getByRole('button', { name: 'Full window' })).toBeAttached();
  });

  test('full window and lock together leave only the view', async () => {
    mkdirSync(outDir, { recursive: true });
    await ownerCreatesRoom(a.page, 'Alice');
    for (const [width, height] of [
      [1280, 800],
      [640, 420],
    ] as const) {
      await a.app.evaluate(
        ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setContentSize(...size),
        [width, height] as [number, number],
      );
      const picture = (name: string) =>
        a.page.screenshot({ path: join(outDir, `full-${String(width)}-${name}.png`) });
      const tile = a.page.getByLabel(/^Your video, Alice/);
      await tile.hover();
      await a.page.getByRole('button', { name: 'Full window' }).click();
      await a.page.mouse.move(300, 200);
      await a.page.mouse.move(310, 210);
      await a.page.waitForTimeout(400);
      await picture('hover');
      await a.page.getByRole('button', { name: 'Lock view' }).click();
      await a.page.mouse.move(200, 200);
      await a.page.mouse.move(210, 210);
      const status = a.page.getByTestId('bare-status');
      await expect(status).toContainText('to unlock');
      await picture('locked-hint');
      await expect(status).not.toContainText('to unlock', { timeout: 8000 });
      expect(await a.page.locator('button:visible').count()).toBe(0);
      const box = (await tile.boundingBox())!;
      const size = await a.page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
      expect(box.x === 0 && box.y === 0).toBe(true);
      expect([Math.round(box.width), Math.round(box.height)]).toEqual([size.w, size.h]);
      await picture('locked');
      await a.page.keyboard.press('Escape'); // unlocks, still full
      await expect(a.page.getByRole('button', { name: 'Lock view' })).toBeVisible();
      await a.page.keyboard.press('Escape');
      await expect(a.page.getByRole('button', { name: 'Exit full window' })).toHaveCount(0);
    }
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
