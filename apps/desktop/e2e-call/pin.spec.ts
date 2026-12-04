import { expect, test } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom, type Client } from './helpers';

test.describe('pinning people in the real app', () => {
  let a: Client;
  let b: Client;

  test.beforeEach(async () => {
    a = await launchClient();
    b = await launchClient();
  });
  test.afterEach(async () => {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  });

  test('with two people either can be pinned to the big tile, from the tile or from the participants sidebar', async () => {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    // Alone: nobody to pin, no participants icon.
    await expect(a.page.getByRole('button', { name: /^Pin / })).toHaveCount(0);
    await expect(a.page.getByRole('button', { name: /participants/i })).toHaveCount(0);

    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);

    // The participants icon appears for both, and the tile has a Pin button on hover.
    await expect(a.page.getByRole('button', { name: 'Show participants (2)' })).toBeVisible();
    const bob = a.page.getByLabel('Video of Bob');
    await bob.hover();
    await a.page.getByRole('button', { name: 'Pin Bob' }).click();

    const stage = a.page.getByLabel('Pinned person');
    await expect(stage.getByLabel('Video of Bob')).toBeVisible();
    // The big tile is bigger than the strip tile.
    const big = await stage.getByLabel('Video of Bob').boundingBox();
    const small = await a.page
      .getByRole('complementary', { name: 'Participants' })
      .getByLabel(/^Your video, Alice/)
      .boundingBox();
    expect(big!.width).toBeGreaterThan(small!.width * 2);

    // Unpin from the tile, then open the participants sidebar and pin yourself from it.
    await stage.getByLabel('Video of Bob').hover();
    await a.page.getByRole('button', { name: 'Unpin Bob' }).click();
    await expect(a.page.getByLabel('Pinned person')).toHaveCount(0);

    await a.page.getByRole('button', { name: 'Show participants (2)' }).click();
    const people = a.page.getByRole('complementary', { name: 'Participants' });
    await expect(people).toContainText('Bob');
    await people.getByRole('button', { name: 'Pin Alice' }).click();
    await expect(a.page.getByLabel('Pinned person').getByLabel(/^Your video, Alice/)).toBeVisible();

    // The other person's view is not affected: pins are personal.
    await expect(b.page.getByLabel('Pinned person')).toHaveCount(0);

    // When the pinned person leaves, the pin ends and the view goes back to the grid.
    await a.page.getByRole('button', { name: 'Unpin Alice' }).click();
    // The sidebar is still open in the grid view: pin Bob from it.
    await a.page
      .getByRole('complementary', { name: 'Participants' })
      .getByRole('button', { name: 'Pin Bob' })
      .click();
    await expect(a.page.getByLabel('Pinned person')).toBeVisible();
    await b.page.getByRole('button', { name: 'Leave' }).click();
    await expect(a.page.getByLabel('Pinned person')).toHaveCount(0);
  });

  test('the share picker answers quickly with two app instances open, and never lists the other HostBridge window', async () => {
    // A HostBridge window is hidden from screen capture, which used to stall window previews by
    // 5 seconds or more with a second instance open.
    await ownerCreatesRoom(a.page, 'Alice');
    const started = Date.now();
    await a.page.getByRole('button', { name: 'Share screen' }).click();
    const picker = a.page.getByRole('dialog', { name: 'Choose what to share' });
    await expect(picker.getByText('Looking for screens and windows')).toHaveCount(0, {
      timeout: 4000,
    });
    expect(Date.now() - started).toBeLessThan(4000);
    await expect(picker.getByRole('tab', { name: 'Entire screen' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(picker.locator('ul button').first()).toBeVisible(); // at least one screen

    await picker.getByRole('tab', { name: 'App windows' }).click();
    await expect(picker.getByRole('button', { name: /^HostBridge$/ })).toHaveCount(0);
  });
});
