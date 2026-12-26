import { expect, test, type Page } from '@playwright/test';
import { cleanLocalDatabase } from './global-setup';
import { joinCall, launchClient, ownerCreatesRoom, registerAccount } from './helpers';

/** Line breaks, Markdown, formatted paste and ticks (ADR-0036, ADR-0037), between two apps. */

/** What the clipboard holds after selecting a ChatGPT answer with the mouse. */
const HTML = `<h3>Why DNS</h3><p>Use <strong>DNS</strong> with <code>dig</code>:</p>
<ol><li><p>Ask the resolver</p><ul><li>it may have a copy</li><li>or ask further</li></ul></li><li><p>Keep the answer</p></li></ol>
<pre><div>js</div><div><code class="language-js">const ip = await lookup('example.com');
if (!ip) {
    throw new Error('not found');
}
</code></div></pre>
<table><thead><tr><th>Record</th><th>Meaning</th></tr></thead><tbody><tr><td>A</td><td>IPv4 address</td></tr><tr><td>MX</td><td>Mail server</td></tr></tbody></table>
<blockquote><p>Names are for people.</p></blockquote>`;

const paste = (page: Page, box: string) =>
  page.getByRole('textbox', { name: box }).evaluate((el, html) => {
    const data = new DataTransfer();
    data.setData('text/html', html);
    data.setData('text/plain', 'Why DNS');
    (el as HTMLElement).focus();
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, HTML);

async function shot(page: Page, name: string) {
  if (process.env['HOSTBRIDGE_SCREENSHOTS']) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results-call/chat/${name}.png` });
  }
}

test('direct messages keep line breaks and formatting, and show sent, delivered and read', async () => {
  test.setTimeout(120_000);
  await cleanLocalDatabase();
  const a = await launchClient();
  const b = await launchClient();
  try {
    await registerAccount(a.page, 'Alice');
    await registerAccount(b.page, 'Bobby');
    await a.page.getByRole('button', { name: /^Direct Messages/ }).click();
    await a.page.getByPlaceholder('Find or start a conversation').fill('Bobby');
    await a.page.getByRole('button', { name: 'Message Bobby' }).click();
    const box = a.page.getByRole('textbox', { name: 'Message Bobby' });
    await box.fill('one');
    await box.press('Shift+Enter');
    await box.pressSequentially('two');
    await box.press('Enter');
    const mine = a.page.getByRole('log', { name: 'Conversation with Bobby' });
    await expect(mine.getByTestId('message-text')).toHaveText('one\ntwo', { useInnerText: true });

    await paste(a.page, 'Message Bobby');
    await expect(box.locator('.md-strong').getByText('DNS', { exact: true })).toBeVisible();
    expect(await box.evaluate((el) => (el as HTMLElement).innerText)).not.toContain('**');
    await box.press('Control+z'); // pasting can be undone
    await expect(box).toHaveText('');
    await paste(a.page, 'Message Bobby');
    await box.press('Enter');
    await expect(mine.locator('ol > li ul > li')).toHaveCount(2);
    await expect(mine.getByRole('img', { name: /^(Sent|Delivered)$/ })).toHaveCount(2);
    await shot(a.page, 'mine-sent');

    await b.page.getByRole('button', { name: /^Direct Messages/ }).click();
    await expect(mine.getByRole('img', { name: 'Delivered' })).toHaveCount(2, { timeout: 30_000 });
    await shot(a.page, 'mine-delivered');
    await b.page.getByRole('button', { name: /^Alice/ }).click({ timeout: 20_000 });
    const theirs = b.page.getByRole('log', { name: 'Conversation with Alice' });
    await expect(theirs.locator('table')).toBeVisible({ timeout: 20_000 });
    await expect(theirs.locator('pre')).toHaveText(/\n {4}throw new Error/);
    await expect(theirs.getByRole('img', { name: /^(Sent|Delivered|Read)$/ })).toHaveCount(0);
    await expect(mine.getByRole('img', { name: 'Read' })).toHaveCount(2, { timeout: 20_000 });
    await shot(a.page, 'mine-read');
    await shot(b.page, 'theirs');
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});

test('the chat of a call keeps line breaks and formatting too', async () => {
  test.setTimeout(120_000);
  const a = await launchClient();
  const b = await launchClient();
  try {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bobby', code);
    for (const page of [a.page, b.page]) {
      await page.getByRole('button', { name: 'Chat', exact: true }).click();
    }
    await paste(a.page, 'Message everyone');
    await a.page.getByLabel('Message everyone').press('Enter');
    for (const page of [a.page, b.page]) {
      const log = page.getByRole('log', { name: 'Chat messages' });
      await expect(log.locator('ol > li ul > li')).toHaveCount(2);
      await expect(log.locator('table')).toBeVisible();
    }
    await shot(a.page, 'call-mine');
    await shot(b.page, 'call-theirs');
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});
