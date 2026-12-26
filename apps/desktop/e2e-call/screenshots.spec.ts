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
    await a.page.mouse.move(300, 250); // the control bar hides when idle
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

test('screenshots of the chat sidebar at the minimum size', async () => {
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
    await a.page.getByRole('button', { name: 'Chat', exact: true }).click();
    await b.page.getByRole('button', { name: 'Chat', exact: true }).click();
    for (const text of [
      'hello 👋',
      'a longer line that has to wrap inside the narrow sidebar ok',
    ]) {
      await b.page.getByLabel('Message everyone').fill(text);
      await b.page.getByLabel('Message everyone').press('Enter');
    }
    await a.page.getByLabel('Message everyone').fill('mine');
    await a.page.getByLabel('Message everyone').press('Enter');
    await a.page.getByRole('button', { name: 'Attach' }).click();
    await a.page.waitForTimeout(500);
    await a.page.screenshot({ path: join(outDir, '7-chat-min-size-emoji.png') });
    await a.page.keyboard.press('Escape');
    await a.page.screenshot({ path: join(outDir, '8-chat-min-size.png') });
    const scrolls = await a.page.evaluate(
      () =>
        document.documentElement.scrollHeight > document.documentElement.clientHeight ||
        document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(scrolls, 'page scrolls with chat open').toBe(false);
    await a.page.getByRole('button', { name: /^Show participants/ }).click();
    await a.page.waitForTimeout(500);
    await a.page.screenshot({ path: join(outDir, '9-participants-min-size.png') });
    const scrolls2 = await a.page.evaluate(
      () =>
        document.documentElement.scrollHeight > document.documentElement.clientHeight ||
        document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(scrolls2, 'page scrolls with participants open').toBe(false);
    await a.page.getByRole('button', { name: 'Pin Bob' }).first().click();
    await a.page.waitForTimeout(500);
    await a.page.screenshot({ path: join(outDir, '10-pinned-min-size.png') });
    await a.page.getByRole('button', { name: 'Hide participants' }).click();
    await a.page.waitForTimeout(500);
    await a.page.screenshot({ path: join(outDir, '11-pinned-sidebar-closed-min-size.png') });
    await a.page.getByRole('button', { name: 'Unpin Bob' }).first().click();
    await a.page.waitForTimeout(500);
    await a.page.screenshot({ path: join(outDir, '12-grid-closed-min-size.png') });
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});

test('screenshots of the owner controls and a closed chat at the minimum size', async () => {
  test.setTimeout(120_000);
  mkdirSync(outDir, { recursive: true });
  const a = await launchClient();
  const b = await launchClient();
  try {
    for (const client of [a, b])
      await client.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]?.setSize(640, 420),
      );
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);
    await a.page.getByRole('button', { name: 'Show admin controls' }).click();
    await a.page.getByRole('button', { name: /^Lock chat/ }).click();
    await a.page.waitForTimeout(400);
    await a.page.screenshot({ path: join(outDir, '13-owner-participants-min-size.png') });
    await b.page.getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(b.page.getByLabel('Message everyone')).toBeDisabled({ timeout: 15_000 });
    await b.page.waitForTimeout(500);
    await b.page.screenshot({ path: join(outDir, '14-guest-chat-closed-min-size.png') });
    await a.page.getByRole('button', { name: 'Chat', exact: true }).click();
    await a.page.waitForTimeout(500);
    await a.page.screenshot({ path: join(outDir, '15-owner-chat-closed-min-size.png') });
    for (const client of [a, b]) {
      const scrolls = await client.page.evaluate(
        () =>
          document.documentElement.scrollHeight > document.documentElement.clientHeight ||
          document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(scrolls, 'page scrolls').toBe(false);
    }
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});

test('screenshots of Settings (each page) and the share picker at the minimum size', async () => {
  test.setTimeout(120_000);
  mkdirSync(outDir, { recursive: true });
  const a = await launchClient();
  try {
    await a.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(640, 420),
    );
    await ownerCreatesRoom(a.page, 'Alice');
    await expect(a.page.getByRole('button', { name: 'Leave' })).toBeVisible();
    await a.page.waitForTimeout(400);

    // Settings: the tiles, then every page. Also checks that nothing scrolls the page itself.
    await a.page.getByRole('button', { name: /^Settings/ }).click();
    const dialog = a.page.getByRole('dialog', { name: 'Settings' });
    await expect(dialog).toBeVisible();
    const shot = async (name: string) => {
      await a.page.waitForTimeout(300);
      await a.page.screenshot({ path: join(outDir, `5-settings-${name}.png`) });
      const pageScrolls = await a.page.evaluate(
        () => document.documentElement.scrollHeight > document.documentElement.clientHeight,
      );
      expect(pageScrolls, `page scrolls on Settings page ${name}`).toBe(false);
    };
    await shot('0-tiles');
    const tiles = dialog.getByRole('list', { name: 'Settings pages' }).getByRole('button');
    const count = await tiles.count();
    for (let i = 0; i < count; i++) {
      await tiles.nth(i).click();
      const title = (await dialog.getByRole('heading', { level: 2 }).textContent()) ?? '';
      if (title === 'Subtitles')
        await expect(dialog.getByRole('radiogroup', { name: 'Speech engine' })).toBeVisible();
      await shot(`${i + 1}-${title.replace(/\W+/g, '-')}`);
      await dialog.getByRole('button', { name: 'Back to all settings' }).click();
    }
    await dialog.getByRole('button', { name: 'Close' }).click();

    // Call options: what people change during a call.
    await a.page.mouse.move(300, 250); // the control bar hides when idle
    await a.page.getByRole('button', { name: 'Call options' }).click();
    const options = a.page.getByRole('dialog', { name: 'Call options' });
    await expect(options).toBeVisible();
    await shot('call-options');
    await options.getByRole('button', { name: 'Close' }).click();

    // Share picker, both tabs.
    await a.page.mouse.move(310, 240);
    await a.page.getByRole('button', { name: 'Share screen' }).click();
    const picker = a.page.getByRole('dialog', { name: 'Choose what to share' });
    await expect(picker).toBeVisible();
    for (const [name, file] of [
      ['Entire screen', 'screen'],
      ['App windows', 'windows'],
    ] as const) {
      await picker.getByRole('tab', { name }).click();
      await a.page.waitForTimeout(1200);
      await a.page.screenshot({ path: join(outDir, `6-share-picker-${file}.png`) });
    }
    await a.page.keyboard.press('Escape');

    // The signed-in start screen, after the call.
    await a.page.mouse.move(320, 230);
    await a.page.getByRole('button', { name: 'Leave' }).click();
    await expect(a.page.getByLabel('Signed in as Alice')).toBeVisible();
    await shot('home-signed-in');
  } finally {
    await a.app.close().catch(() => undefined);
  }
});
