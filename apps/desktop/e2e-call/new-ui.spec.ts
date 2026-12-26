import { expect, test } from '@playwright/test';
import { launchClient, ownerCreatesRoom, registerAccount } from './helpers';
import { cleanLocalDatabase } from './global-setup';

// New UI behaviour, one app instance with fake devices (needs the local services).
test('in-call chat: Attach opens Emoji and Subtitles tabs; emoji is inserted, subtitles show the empty state', async () => {
  test.setTimeout(120_000);
  const a = await launchClient();
  try {
    await ownerCreatesRoom(a.page, 'Alice');
    await a.page.getByRole('button', { name: 'Chat', exact: true }).click();
    const input = a.page.getByLabel('Message everyone');
    await expect(input).toBeVisible();
    await expect(a.page.getByRole('button', { name: 'Add emoji' })).toHaveCount(0);

    await a.page.getByRole('button', { name: 'Attach' }).click();
    const popup = a.page.getByRole('dialog', { name: 'Attach' });
    await expect(popup.getByRole('tab', { name: 'Emoji' })).toBeVisible();

    await popup.getByRole('tab', { name: 'Subtitles' }).click();
    await expect(popup.getByRole('tabpanel')).toContainText(/Nothing saved/);

    await popup.getByRole('tab', { name: 'Emoji' }).click();
    await popup.getByRole('group', { name: 'Emoji' }).getByRole('button').first().click();
    await expect(input).not.toHaveText('');
  } finally {
    await a.app.close().catch(() => undefined);
  }
});

test('direct messages: message menu offers Select/Copy/Forward/Delete; Delete for everyone leaves a tombstone for the other person', async () => {
  test.setTimeout(150_000);
  await cleanLocalDatabase();
  const a = await launchClient();
  const b = await launchClient();
  try {
    await registerAccount(a.page, 'Alice');
    await registerAccount(b.page, 'Bobby');
    await a.page.getByRole('button', { name: /^Direct Messages/ }).click();
    const find = a.page.getByPlaceholder('Find or start a conversation');
    await find.fill('Bobby');
    await a.page.getByRole('button', { name: 'Message Bobby' }).click();
    await a.page.getByRole('textbox', { name: 'Message Bobby' }).fill('menu test message');
    await a.page.getByRole('button', { name: 'Send message' }).click();
    const mine = a.page.getByRole('log', { name: 'Conversation with Bobby' });
    await expect(mine).toContainText('menu test message');

    await b.page.getByRole('button', { name: /^Direct Messages/ }).click();
    await b.page.getByRole('button', { name: /^Alice/ }).click({ timeout: 20_000 });
    const theirs = b.page.getByRole('log', { name: 'Conversation with Alice' });
    await expect(theirs).toContainText('menu test message', { timeout: 20_000 });
    // Both apps are open, so each says the other one is online.
    await expect(b.page.getByText('Online', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(a.page.getByText('Online', { exact: true })).toBeVisible({ timeout: 20_000 });

    await mine.getByText('menu test message').click({ button: 'right' });
    for (const name of ['Select', 'Copy', 'Forward', 'Delete']) {
      await expect(a.page.getByRole('menuitem', { name, exact: true })).toBeVisible();
    }
    await a.page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await a.page.getByRole('button', { name: 'Delete for everyone' }).click();

    await expect(theirs).toContainText('This message was deleted', { timeout: 20_000 });
    await expect(theirs).not.toContainText('menu test message');
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});
