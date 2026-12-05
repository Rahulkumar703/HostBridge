import { expect, test } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom } from './helpers';

// In-call chat between two real app instances (needs the local services: pnpm services:up).
test('chat: send, unread badge, system lines, timer, and a fresh chat after rejoining', async () => {
  test.setTimeout(150_000);
  const a = await launchClient();
  const b = await launchClient();
  try {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);

    // A opens the chat: it sees that Bob joined, with a time into the meeting.
    await a.page.getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(a.page.getByRole('log', { name: 'Chat messages' })).toContainText(
      /Bob joined the call at \d{1,2}:\d{2} (AM|PM)/,
    );

    // A sends; B (chat closed) gets a badge with 1.
    await a.page.getByLabel('Message everyone').fill('hello 👋');
    await a.page.getByLabel('Message everyone').press('Enter');
    await expect(a.page.getByRole('log')).toContainText('hello 👋');
    const bChat = b.page.getByRole('button', { name: 'Chat, 1 unread' });
    await expect(bChat).toBeVisible({ timeout: 15_000 });

    // B opens it: the badge clears, the message is under Alice, Alice is shown as present.
    await bChat.click();
    const bLog = b.page.getByRole('log', { name: 'Chat messages' });
    await expect(bLog).toContainText('Alice');
    await expect(bLog).toContainText('hello 👋');
    await expect(bLog).toContainText('Alice is in the call');
    await expect(bLog).toContainText(/Meeting started by Alice at \d{1,2}:\d{2} (AM|PM)/);
    await expect(b.page.getByRole('button', { name: 'Chat', exact: true })).toBeVisible();

    // The timer advances.
    const timer = a.page.getByRole('timer');
    const first = await timer.innerText();
    await expect.poll(() => timer.innerText(), { timeout: 10_000 }).not.toBe(first);

    // Bob leaves and rejoins: the chat starts empty.
    await b.page.mouse.move(300, 250);
    await b.page.getByRole('button', { name: 'Leave' }).click();
    await expect(b.page.getByLabel('Room code')).toBeVisible();
    await joinCall(b.page, 'Bob', code);
    await b.page.getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(b.page.getByRole('log', { name: 'Chat messages' })).not.toContainText('hello');
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});
