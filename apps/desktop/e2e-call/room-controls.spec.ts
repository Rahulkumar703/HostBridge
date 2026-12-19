import { expect, test } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom } from './helpers';

// Owner room controls from the host-only Admin sidebar tab (needs the local services: pnpm services:up).
test('lock: a third person is refused while locked and can join after unlocking', async () => {
  test.setTimeout(150_000);
  const a = await launchClient();
  const b = await launchClient();
  const c = await launchClient();
  try {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await a.page.getByRole('button', { name: 'Show admin controls' }).click();
    const lock = a.page.getByRole('button', { name: 'Lock room' });
    await lock.click();
    await expect(lock).toHaveAttribute('aria-pressed', 'true');

    await c.page.getByLabel('Your name').fill('Cleo');
    await c.page.getByLabel('Room code').fill(code);
    await c.page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(c.page.getByRole('alert')).toContainText(/locked/i, { timeout: 20_000 });

    await lock.click();
    await expect(lock).toHaveAttribute('aria-pressed', 'false');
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
    await a.page.getByRole('button', { name: 'Show admin controls' }).click();
    const close = a.page.getByRole('button', { name: 'Lock chat' });
    await close.click();
    await expect(close).toHaveAttribute('aria-pressed', 'true');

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

test('remove: the owner removes a guest from the Admin tab and the guest is told', async () => {
  test.setTimeout(150_000);
  const a = await launchClient();
  const b = await launchClient();
  try {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await a.page.getByRole('button', { name: 'Show admin controls' }).click();
    await a.page.getByRole('button', { name: 'Remove Bob from the room' }).click();
    const confirm = a.page.getByRole('alertdialog', { name: 'Remove Bob from the room?' });
    await confirm.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(b.page.getByRole('alert')).toContainText('owner removed you', { timeout: 20_000 });
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});
