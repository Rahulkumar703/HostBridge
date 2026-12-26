import { expect, test } from '@playwright/test';
import { cleanLocalDatabase } from './global-setup';
import { launchClient, registerAccount } from './helpers';

/** The message box shows formatting while you write: real keys, a real cursor (ADR-0037). */
test('the message box formats while writing, and the cursor and keys behave', async () => {
  test.setTimeout(90_000);
  await cleanLocalDatabase();
  const a = await launchClient();
  const b = await launchClient();
  try {
    await registerAccount(a.page, 'Alice');
    await registerAccount(b.page, 'Bobby');
    const { page } = a;
    await page.getByRole('button', { name: /^Direct Messages/ }).click();
    await page.getByPlaceholder('Find or start a conversation').fill('Bobby');
    await page.getByRole('button', { name: 'Message Bobby' }).click();
    const box = page.getByRole('textbox', { name: 'Message Bobby' });
    /** The text as sent, with its signs. */
    const raw = () => box.evaluate((el) => el.textContent);
    const clear = async () => {
      await box.press('Control+a');
      await box.press('Delete');
      expect(await raw()).toBe('');
    };
    const shot = async (name: string) => {
      if (!process.env['HOSTBRIDGE_SCREENSHOTS']) return;
      await page.screenshot({ path: `test-results-call/chat/${name}.png` });
    };
    await box.click();

    await page.keyboard.type('say **asd** ok', { delay: 10 });
    expect(await raw()).toBe('say **asd** ok');
    expect(await box.innerText()).toBe('say asd ok');
    await expect(box.locator('.md-strong')).toHaveText('asd');

    // Back over " ok", then into the bold word.
    for (let i = 0; i < 3; i++) await box.press('Backspace');
    expect(await raw()).toBe('say **asd**');
    await box.press('Backspace');
    expect(await raw()).toBe('say **as**');
    await page.keyboard.type('!'); // still in the bold word, like in any editor
    expect(await raw()).toBe('say **as!**');
    await box.press('Backspace');
    await box.press('ArrowLeft');
    await page.keyboard.type('X');
    expect(await raw()).toBe('say **aXs**');
    await box.press('Control+Backspace');
    expect(await raw()).toBe('say **s**');
    await box.press('Control+z');
    expect(await raw()).toBe('say **aXs**');
    await box.press('Home');
    await page.keyboard.type('I ');
    expect(await raw()).toBe('I say **aXs**');
    await box.press('Control+a');
    await page.keyboard.type('new');
    expect(await raw()).toBe('new');
    await clear();

    // Lines, bullets, a heading.
    await page.keyboard.type('## Plan');
    await box.press('Shift+Enter');
    await page.keyboard.type('- first');
    await box.press('Shift+Enter');
    await page.keyboard.type('- *second* with `code`');
    expect(await raw()).toBe('## Plan\n- first\n- *second* with `code`');
    expect(await box.innerText()).toBe('Plan\nfirst\nsecond with code');
    await shot('input');
    await box.press('ArrowUp');
    await box.press('Home');
    await page.keyboard.type('the ');
    expect(await raw()).toBe('## Plan\n- the first\n- *second* with `code`');
    await box.press('Home');
    await box.press('Backspace'); // the bullet becomes a normal line
    expect(await raw()).toBe('## Plan\nthe first\n- *second* with `code`');
    await box.press('Control+z');

    // An empty last line, and the box growing and scrolling with the cursor.
    await box.press('Control+End');
    for (const line of ['', 'four', 'five', 'six']) {
      await box.press('Shift+Enter');
      if (line) await page.keyboard.type(line);
    }
    expect(await raw()).toMatch(/`code`\n\nfour\nfive\nsix$/);
    const bottom = () => box.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
    expect(await bottom()).toBeLessThan(3);
    await box.press('Control+Home');
    await page.keyboard.type('A');
    expect(await raw()).toMatch(/^## APlan/);
    expect(await box.evaluate((el) => el.scrollTop)).toBeLessThan(15);

    // Copy with formatting and paste it again.
    const all = (await raw()) ?? '';
    await box.press('Control+a');
    // Not the real clipboard: it belongs to the person at this PC.
    const cut = await box.evaluate((el) => {
      const clipboardData = new DataTransfer();
      el.dispatchEvent(new ClipboardEvent('cut', { clipboardData, bubbles: true }));
      return clipboardData.getData('text/plain');
    });
    expect(cut).toBe(all);
    expect(await raw()).toBe('');
    await expect(box).toHaveAttribute('data-empty', 'true');
    await box.evaluate((el, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      el.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
      );
    }, cut);
    expect(await raw()).toBe(all);
    await box.press('Enter');
    expect(await raw()).toBe('');
    const mine = page.getByRole('log', { name: 'Conversation with Bobby' });
    await expect(mine.locator('ul > li')).toHaveCount(2);

    // An emoji goes where the cursor was.
    await page.keyboard.type('ab');
    await box.press('ArrowLeft');
    await page.getByRole('button', { name: 'Add emoji' }).click();
    await page.getByRole('button', { name: 'thumbs up' }).click();
    await expect.poll(raw).toBe('a👍b');

    // Composed characters (other keyboards) arrive while the browser edits the box itself.
    await clear();
    const cdp = await page.context().newCDPSession(page);
    await page.keyboard.type('**x** ');
    await cdp.send('Input.imeSetComposition', { text: 'नम', selectionStart: 2, selectionEnd: 2 });
    await cdp.send('Input.insertText', { text: 'नमस्ते' });
    expect(await raw()).toBe('**x** नमस्ते');
    await page.keyboard.type('!');
    expect(await raw()).toBe('**x** नमस्ते!');
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});
