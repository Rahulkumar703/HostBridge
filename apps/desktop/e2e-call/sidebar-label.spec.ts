import { expect, test } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom } from './helpers';

test('in the participants sidebar the name label is as wide as the name, not the whole tile', async () => {
  const a = await launchClient();
  const b = await launchClient();
  try {
    const code = await ownerCreatesRoom(a.page, 'Al');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);
    await a.page.getByLabel('Video of Bob').hover();
    await a.page.getByRole('button', { name: 'Pin Bob' }).click();

    // Alice's own tile is now a small tile in the sidebar.
    const tile = a.page.getByLabel('Your video, Al');
    await expect(tile).toBeVisible();
    const tileBox = await tile.boundingBox();
    const labelBox = await tile.locator('figcaption').boundingBox();
    expect(tileBox && labelBox).toBeTruthy();
    expect(labelBox!.width).toBeLessThan(tileBox!.width - 40);
    await a.page.screenshot({ path: 'test-results-call/screens/5-sidebar-label.png' });
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});
