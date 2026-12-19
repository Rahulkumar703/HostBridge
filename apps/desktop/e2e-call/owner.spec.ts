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

    // The owner opens Settings > My rooms (live room controls), sees Bob and removes him.
    await a.page.getByRole('button', { name: /^Signed in as/ }).click();
    await a.page.getByRole('tab', { name: 'My rooms' }).click();
    const controls = a.page.getByRole('region', { name: 'Room owner controls' });
    await expect(controls.getByText('Bob')).toBeVisible({ timeout: 20_000 });
    await controls.getByRole('button', { name: 'Remove Bob' }).click();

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

    await a.page.getByRole('button', { name: /^Signed in as/ }).click();
    await a.page.getByRole('tab', { name: 'My rooms' }).click();
    await a.page.getByRole('button', { name: 'End room' }).click();
    await a.page.getByRole('button', { name: 'Yes, end the room' }).click();

    await expect(b.page.getByRole('alert')).toContainText('owner ended', { timeout: 20_000 });
    await expect(a.page.getByRole('button', { name: 'Create room' })).toBeVisible();

    // A late joiner is refused.
    await b.page.getByLabel('Your name').fill('Gus');
    await b.page.getByLabel('Room code').fill(code);
    await b.page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(b.page.getByRole('alert')).toContainText('not available', { timeout: 20_000 });
  });
});
