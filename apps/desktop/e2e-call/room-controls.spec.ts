import { expect, test } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom } from './helpers';

// Owner room controls from the participants sidebar (needs the local services: pnpm services:up).
test('lock: a third person is refused while locked and can join after unlocking', async () => {
  test.setTimeout(150_000);
  const a = await launchClient();
  const b = await launchClient();
  const c = await launchClient();
  try {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await a.page.getByRole('button', { name: /^Show participants/ }).click();
    const lock = a.page.getByRole('switch', { name: 'Lock room' });
    await lock.click();
    await expect(lock).toHaveAttribute('aria-checked', 'true');

    await c.page.getByLabel('Your name').fill('Cleo');
    await c.page.getByLabel('Room code').fill(code);
    await c.page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(c.page.getByRole('alert')).toContainText(/locked/i, { timeout: 20_000 });

    await lock.click();
    await expect(lock).toHaveAttribute('aria-checked', 'false');
    await c.page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(c.page.getByRole('region', { name: 'Call' })).toBeVisible({ timeout: 20_000 });
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close(), c.app.close()]);
  }
});

test('close chat: the guest cannot send, the owner still can', async () => {
  test.setTimeout(150_000);
  const a = await launchClient();
  const b = await launchClient();
  try {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await a.page.getByRole('button', { name: /^Show participants/ }).click();
    const close = a.page.getByRole('switch', { name: 'Close chat' });
    await close.click();
    await expect(close).toHaveAttribute('aria-checked', 'true');

    await b.page.getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(
      b.page.getByRole('status').filter({ hasText: 'The owner closed the chat.' }),
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(b.page.getByLabel('Message everyone')).toBeDisabled();
    await expect(b.page.getByRole('button', { name: 'Add emoji' })).toBeDisabled();

    await a.page.getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(a.page.getByText('Chat is closed for others')).toBeVisible();
    await a.page.getByLabel('Message everyone').fill('owner here');
    await a.page.getByLabel('Message everyone').press('Enter');
    await expect(b.page.getByRole('log')).toContainText('owner here', { timeout: 15_000 });
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});

test('remove: the owner removes a guest from the sidebar and the guest is told', async () => {
  test.setTimeout(150_000);
  const a = await launchClient();
  const b = await launchClient();
  try {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await a.page.getByRole('button', { name: /^Show participants/ }).click();
    const tile = a.page.getByRole('complementary', { name: 'Participants' }).locator('figure', {
      hasText: 'Bob',
    });
    await tile.hover();
    await a.page.getByRole('button', { name: 'Remove Bob' }).click();
    await a.page.getByRole('button', { name: 'Yes, remove Bob' }).click();
    await expect(b.page.getByRole('alert')).toContainText('owner removed you', { timeout: 20_000 });
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});
