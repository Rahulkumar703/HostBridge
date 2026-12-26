import { expect, test } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom, registerAccount, type Client } from './helpers';

test.describe('room owner controls with real LiveKit', () => {
  let a: Client;
  let b: Client;

  test.beforeEach(async () => {
    a = await launchClient();
    b = await launchClient();
  });
  test.afterEach(async () => {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  });

  test('the owner removes a signed-in person, who is told and cannot get back in', async () => {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await registerAccount(b.page, 'Bob');
    await b.page.getByLabel('Room code').fill(code);
    await b.page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(b.page.getByRole('region', { name: 'Call' })).toBeVisible({ timeout: 20_000 });

    // The owner opens the admin controls of the call, sees Bob and removes him.
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2, { timeout: 20_000 });
    await a.page.getByRole('button', { name: 'Show admin controls' }).click();
    await a.page.getByRole('button', { name: 'Remove Bob from the room' }).click();
    await a.page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();

    // Bob is told why and is back at the start screen.
    await expect(b.page.getByRole('alert')).toContainText('owner removed you', { timeout: 20_000 });
    await expect(b.page.getByRole('button', { name: 'Create room' })).toBeVisible();

    // Trying again with the same code is refused, with a clear message.
    await b.page.getByLabel('Room code').fill(code);
    await b.page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(b.page.getByRole('alert')).toContainText('removed you', { timeout: 20_000 });
  });

  test('ending the room tells everyone and refuses new joins', async () => {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Gus', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2, { timeout: 20_000 });

    await a.page.getByRole('button', { name: /^Settings/ }).click();
    await a.page.getByRole('button', { name: /^My rooms/ }).click();
    await a.page.getByRole('button', { name: /^End room/ }).click();
    await a.page.getByRole('button', { name: /^Yes, end/ }).click();

    await expect(b.page.getByRole('alert')).toContainText('owner ended', { timeout: 20_000 });
    await expect(a.page.getByRole('button', { name: 'Create room' })).toBeVisible();

    // A late joiner is refused.
    await b.page.getByLabel('Your name').fill('Gus');
    await b.page.getByLabel('Room code').fill(code);
    await b.page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(b.page.getByRole('alert')).toContainText('not available', { timeout: 20_000 });
  });

  test('admin settings are kept after everyone left, also for people who come back', async () => {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await registerAccount(b.page, 'Bob');
    const join = async () => {
      await b.page.getByLabel('Room code').fill(code);
      await b.page.getByRole('button', { name: 'Join', exact: true }).click();
      await expect(b.page.getByRole('region', { name: 'Call' })).toBeVisible({ timeout: 20_000 });
    };
    const admin = (name: string) => a.page.getByRole('button', { name, exact: true });
    await join();
    await expect(b.page.getByRole('button', { name: 'Turn microphone off' })).toBeVisible();
    await admin('Show admin controls').click();
    await admin('Turn off mics').click();
    await admin('Turn off camera for Bob').click();
    await admin('Lock chat').click();
    await expect(admin('Allow camera for Bob')).toBeVisible();
    await expect(b.page.getByRole('button', { name: /the host turned/i })).toHaveCount(2);

    for (const { page } of [a, b]) await page.getByRole('button', { name: 'Leave' }).click();
    await expect(a.page.getByRole('button', { name: 'Create room' })).toBeVisible();

    // My rooms only joins and ends; the call shows the switches as they were left.
    await a.page.getByRole('button', { name: /^Settings/ }).click();
    await a.page.getByRole('button', { name: /^My rooms/ }).click();
    await expect(a.page.getByRole('button', { name: /Lock|Controls/ })).toHaveCount(0);
    await a.page
      .getByTestId('settings-page')
      .getByRole('button', { name: /^Join room/ })
      .click();
    await expect(a.page.getByRole('region', { name: 'Call' })).toBeVisible({ timeout: 20_000 });
    await expect(a.page.getByRole('button', { name: 'Turn microphone off' })).toBeVisible();
    await join();
    await expect(b.page.getByRole('button', { name: /the host turned/i })).toHaveCount(2);
    await admin('Show admin controls').click();
    await expect(admin('Allow mics')).toHaveAttribute('aria-pressed', 'true');
    await expect(admin('Lock chat')).toHaveAttribute('aria-pressed', 'true');
    await expect(admin('Allow camera for Bob')).toBeVisible();

    // Allowed again: Bob can switch both on himself, nothing starts by itself.
    await admin('Allow mics').click();
    await admin('Allow camera for Bob').click();
    await b.page.getByRole('button', { name: 'Turn microphone on' }).click();
    await b.page.getByRole('button', { name: 'Turn camera on' }).click();
    await expect(b.page.getByRole('button', { name: 'Turn camera off' })).toBeVisible();
  });
});
