import { expect, test } from '@playwright/test';
import { launchClient, ownerCreatesRoom, registerAccount, writeTestSettings } from './helpers';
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

    await popup.getByRole('tab', { name: 'Captions' }).click();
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

test('Messages: the clip has emoji and the saved captions of calls with that person', async () => {
  test.setTimeout(120_000);
  await cleanLocalDatabase();
  const [a, b] = await Promise.all([
    launchClient({ prepareUserData: (dir) => writeTestSettings(dir, { captureHidden: false }) }),
    launchClient(),
  ]);
  try {
    await registerAccount(a.page, 'Alice');
    await registerAccount(b.page, 'Bobby');
    const { page } = a;
    await page.getByRole('button', { name: /^Direct Messages/ }).click();
    await page.getByPlaceholder('Find or start a conversation').fill('Bobby');
    await page.getByRole('button', { name: 'Message Bobby' }).click();
    await page.getByRole('button', { name: 'Start voice call with Bobby' }).click();
    const call = page.getByRole('region', { name: 'Call' });
    await expect(call).toBeVisible({ timeout: 20_000 });
    const code = (await call.locator('.select-all').innerText()).trim();
    // What the captions of the call would save. A new person has saving on from the start.
    await page.evaluate(
      (room) =>
        window.hostbridge.history.append({
          code: room,
          session: 'test-session',
          entries: [
            { t: Date.now(), kind: 'line', who: 'Bobby', src: 'mic', text: 'See you at five' },
          ],
        }),
      code.replaceAll('-', ''),
    );
    await page.getByRole('button', { name: 'Leave' }).click();
    await expect(call).toBeHidden();
    const box = page.getByRole('textbox', { name: 'Message Bobby' });
    await page.getByRole('button', { name: /^Direct Messages/ }).click(); // home after a call
    const person = page.getByRole('button', { name: /^Bobby/ }).first();
    await expect(box.or(person).first()).toBeVisible();
    if (!(await box.isVisible())) await person.click();
    await expect(box).toBeVisible();
    await a.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(640, 420),
    );
    await page.getByRole('button', { name: 'Attach' }).click();
    const popup = page.getByRole('dialog', { name: 'Attach' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'test-results-call/chat/clip-emoji-640.png' });
    const tab = await popup.getByRole('tab', { name: 'Captions' }).boundingBox();
    const card = await page.getByRole('region', { name: 'Conversation with Bobby' }).boundingBox();
    expect(tab!.y).toBeGreaterThanOrEqual(card!.y); // not cut off at the smallest size
    await popup.getByRole('button', { name: 'thumbs up' }).click();
    await expect(box).toHaveText('👍');
    await popup.getByRole('tab', { name: 'Captions' }).click();
    await popup.getByRole('button', { name: /1 line/ }).click();
    await expect(popup.getByRole('status')).toContainText('1 item');
    await page.screenshot({ path: 'test-results-call/chat/clip-captions-640.png' });
    await popup.getByRole('button', { name: 'Send captions' }).click();
    await expect(popup.getByText('Sent to the chat.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popup).toBeHidden();
    const log = page.getByRole('log', { name: 'Conversation with Bobby' });
    await expect(log.getByText('See you at five')).toBeVisible();
    await page.screenshot({ path: 'test-results-call/chat/clip-sent-640.png' });
  } finally {
    await Promise.all([a.app.close(), b.app.close()]);
  }
});
