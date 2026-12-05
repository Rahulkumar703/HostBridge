import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchClient, ownerCreatesRoom } from './helpers';

// Alone in a room: "Waiting for others to join" must never cover the video, the own-share card
// or the control bar, with and without screen sharing, at the minimum window size.
const outDir = join(__dirname, '..', '..', '..', 'test-results', 'waiting-note');

test('waiting note does not overlap the share card or the tiles', async () => {
  mkdirSync(outDir, { recursive: true });
  const a = await launchClient();
  try {
    await a.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(640, 420),
    );
    await ownerCreatesRoom(a.page, 'Alice');
    const note = a.page.getByTestId('waiting-note');
    await expect(note).toBeVisible();
    await expect(a.page.getByLabel('Your video')).toBeVisible();

    const box = async (loc: typeof note) => {
      const b = await loc.boundingBox();
      if (!b) throw new Error('no box');
      return b;
    };
    const overlaps = (
      p: { x: number; y: number; width: number; height: number },
      q: { x: number; y: number; width: number; height: number },
    ) => p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;

    await a.page.mouse.move(300, 200); // wake the control bar
    const tile = a.page.getByLabel('Your video');
    expect(overlaps(await box(note), await box(tile))).toBe(false);
    await a.page.screenshot({ path: join(outDir, '1-alone-camera-640x420.png') });

    await a.page.getByRole('button', { name: 'Share screen' }).click();
    const picker = a.page.getByRole('dialog', { name: 'Choose what to share' });
    await picker.locator('ul button').first().click({ timeout: 15_000 });
    await expect(a.page.getByRole('button', { name: 'Stop sharing', pressed: true })).toBeVisible({
      timeout: 20_000,
    });
    const card = a.page.getByText('Everyone can see your screen now').locator('..').locator('..');
    await expect(card).toBeVisible();
    await a.page.mouse.move(300, 200);

    const noteBox = await box(note);
    expect(overlaps(noteBox, await box(card))).toBe(false);
    expect(
      overlaps(noteBox, await box(a.page.getByRole('button', { name: 'Stop sharing' }).first())),
    ).toBe(false);
    expect(await note.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
    // Whatever is at the card centre is the card (or inside it), never the note.
    const hit = await a.page.evaluate(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.closest('[data-testid="waiting-note"]') !== null,
      { x: noteBox.x + noteBox.width / 2, y: noteBox.y + noteBox.height / 2 },
    );
    expect(hit).toBe(false);
    await a.page.screenshot({ path: join(outDir, '2-alone-sharing-640x420.png') });

    // The card's Stop sharing button must clear the floating control bar, at both sizes, with the
    // sidebar open and closed.
    const cardStop = a.page
      .getByTestId('own-share-card')
      .getByRole('button', { name: 'Stop sharing' });
    const bar = a.page
      .locator('.card')
      .filter({ has: a.page.getByRole('button', { name: 'Leave' }) });
    for (const [w, h] of [
      [640, 420],
      [960, 676],
    ] as const) {
      await a.app.evaluate(
        ({ BrowserWindow }, [width, height]) =>
          BrowserWindow.getAllWindows()[0]?.setSize(width!, height!),
        [w, h],
      );
      for (const open of [true, false]) {
        const toggle = a.page.getByRole('button', { name: /^(Hide|Show) participants/ });
        const isOpen = (await toggle.getAttribute('aria-label'))?.startsWith('Hide') ?? false;
        if (isOpen !== open) await toggle.click();
        await a.page.mouse.move(300 + w / 10, 200);
        await expect(cardStop).toBeVisible();
        await expect(bar).toHaveCSS('pointer-events', 'auto');
        expect(overlaps(await box(cardStop), await box(bar))).toBe(false);
        expect(overlaps(await box(note), await box(cardStop))).toBe(false);
        // With the sidebar closed the room code pill floats above the bar: clear of the button too.
        const code = a.page.locator('.pill').filter({ hasText: 'Room code' });
        if ((await code.count()) > 0) {
          expect(overlaps(await box(cardStop), await box(code.first()))).toBe(false);
        }
        await a.page.screenshot({
          path: join(outDir, `3-sharing-${w}x${h}-sidebar-${open ? 'open' : 'closed'}.png`),
        });
      }
    }
  } finally {
    await a.app.close().catch(() => undefined);
  }
});
