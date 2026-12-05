import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom } from './helpers';

// Layout check for the subtitle UI at the minimum window size. Opt-in screenshots.
// The engine is faked in the main process (no model download): the real preload bridge is used.
// Run: HOSTBRIDGE_SCREENSHOTS=1 pnpm exec playwright test -c apps/desktop/playwright.call.config.ts subtitles-layout
test.skip(process.env['HOSTBRIDGE_SCREENSHOTS'] !== '1', 'Set HOSTBRIDGE_SCREENSHOTS=1');

const outDir = join(__dirname, '..', 'test-results-call', 'screens');

async function box(page: Page, selector: ReturnType<Page['getByRole']>) {
  const b = await selector.boundingBox();
  expect(b).not.toBeNull();
  return b!;
}

test('subtitle header icon, popover and bar fit at 640x420', async () => {
  test.setTimeout(120_000);
  mkdirSync(outDir, { recursive: true });
  const a = await launchClient();
  const b = await launchClient();
  try {
    await a.app.evaluate(({ BrowserWindow, ipcMain }) => {
      const win = BrowserWindow.getAllWindows()[0]!;
      for (const channel of ['subtitles:start', 'subtitles:stop', 'subtitles:getStatus']) {
        ipcMain.removeHandler(channel);
      }
      ipcMain.removeAllListeners('subtitles:port');
      let port: Electron.MessagePortMain | null = null;
      ipcMain.on('subtitles:port', (event) => {
        port = event.ports[0] ?? null;
      });
      ipcMain.handle('subtitles:start', () => {
        win.webContents.send('subtitles:status', { state: 'on' });
        const lines = [
          'so the plan for tomorrow is to ship the build',
          'and then we can look at the memory numbers together',
          'a longer line that has to wrap inside the narrow bar at the smallest window size ok',
        ];
        lines.forEach((text, seq) =>
          port?.postMessage({ sourceId: 'mic:guest:fake', seq, text, final: true }),
        );
      });
      ipcMain.handle('subtitles:stop', () => {
        win.webContents.send('subtitles:status', { state: 'off' });
      });
      ipcMain.handle('subtitles:getStatus', () => ({ state: 'off' }));
    });
    await a.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(640, 420),
    );
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);
    await a.page.waitForTimeout(500);
    await a.page.screenshot({ path: join(outDir, 'sub-1-header-icon.png') });

    await a.page.getByRole('button', { name: 'Subtitle sources' }).click();
    await expect(a.page.getByRole('group', { name: 'Subtitle sources' })).toBeVisible();
    await a.page.screenshot({ path: join(outDir, 'sub-2-popover.png') });
    const popover = await box(a.page, a.page.getByRole('group', { name: 'Subtitle sources' }));
    const vw = await a.page.evaluate(() => window.innerWidth);
    expect(popover.x).toBeGreaterThanOrEqual(0);
    expect(popover.x + popover.width).toBeLessThanOrEqual(vw);
    await a.page.keyboard.press('Escape');

    await a.page.getByRole('button', { name: 'Turn subtitles on' }).click();
    const bar = a.page.getByRole('region', { name: 'Subtitles' });
    await expect(bar).toBeVisible({ timeout: 10_000 });
    await a.page.waitForTimeout(600);
    await a.page.screenshot({ path: join(outDir, 'sub-3-bar.png') });

    const barBox = await box(a.page, bar);
    const controls = a.page.getByRole('button', { name: /Turn microphone/ });
    const ctl = await box(a.page, controls);
    expect(barBox.y + barBox.height).toBeLessThanOrEqual(ctl.y + 1);
    const scroll = await a.page.evaluate(() => ({
      h: document.documentElement.scrollHeight - window.innerHeight,
      w: document.documentElement.scrollWidth - window.innerWidth,
    }));
    expect(scroll.h).toBeLessThanOrEqual(0);
    expect(scroll.w).toBeLessThanOrEqual(0);
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});
