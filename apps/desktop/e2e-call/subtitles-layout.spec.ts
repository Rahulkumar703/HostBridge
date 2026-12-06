import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom, type Client } from './helpers';

// Layout check for the subtitle UI at the minimum window size. Opt-in screenshots.
// The engine is faked in the main process (no model download): the real preload bridge is used.
// Run: HOSTBRIDGE_SCREENSHOTS=1 pnpm exec playwright test -c apps/desktop/playwright.call.config.ts subtitles-layout
test.skip(process.env['HOSTBRIDGE_SCREENSHOTS'] !== '1', 'Set HOSTBRIDGE_SCREENSHOTS=1');

const outDir = join(__dirname, '..', 'test-results-call', 'screens');

async function fakeEngine(a: Client): Promise<void> {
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
        'good morning everyone and welcome to the weekly sync',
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
}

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
    await fakeEngine(a);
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
    const sizes: [number, number][] = [
      [640, 420],
      [960, 676],
    ];

    const barBox = await box(a.page, bar);
    const controls = a.page.getByRole('button', { name: /Turn microphone/ });
    const ctl = await box(a.page, controls);
    expect(barBox.y + barBox.height).toBeLessThanOrEqual(ctl.y + 1);
    // Default panel at 640x420 is 7.5 rem (120 px); levels are 6.5, 9, 12, 16, 20, 26 rem.
    expect(barBox.height).toBeGreaterThanOrEqual(104);
    expect(barBox.height).toBeLessThanOrEqual(125);
    // The panel takes its own space: no video tile may reach into it.
    const tiles = await a.page.getByLabel(/^(Video of |Your video)/).all();
    for (const tile of tiles) {
      const t = await box(a.page, tile);
      expect(t.y + t.height).toBeLessThanOrEqual(barBox.y + 1);
    }
    const scroll = await a.page.evaluate(() => ({
      h: document.documentElement.scrollHeight - window.innerHeight,
      w: document.documentElement.scrollWidth - window.innerWidth,
    }));
    expect(scroll.h).toBeLessThanOrEqual(0);
    expect(scroll.w).toBeLessThanOrEqual(0);
    for (const [w, h] of sizes.slice(1)) {
      await a.app.evaluate(
        ({ BrowserWindow }, [ww, hh]) => {
          BrowserWindow.getAllWindows()[0]?.setSize(ww!, hh!);
        },
        [w, h],
      );
      await a.page.waitForTimeout(600);
      await a.page.screenshot({ path: join(outDir, `sub-4-bar-${w}x${h}.png`) });
      const wide = await box(a.page, bar);
      const wideCtl = await box(a.page, controls);
      expect(wide.y + wide.height).toBeLessThanOrEqual(wideCtl.y + 1);
    }
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});

const VIDEO =
  '[aria-label^="Video of "], [aria-label^="Your video"], [aria-label^="Screen share of"]';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Everything on screen that shows video, plus the stage containers, against the subtitle panel. */
async function measure(page: Page) {
  return page.evaluate((videoSelector) => {
    /** The part of the element that is really on screen: clipped by every scrolling ancestor. */
    const rect = (el: Element): Rect => {
      const r = el.getBoundingClientRect();
      let l = r.left;
      let t = r.top;
      let rr = r.right;
      let b = r.bottom;
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (getComputedStyle(p).overflow === 'visible') continue;
        const pr = p.getBoundingClientRect();
        l = Math.max(l, pr.left);
        t = Math.max(t, pr.top);
        rr = Math.min(rr, pr.right);
        b = Math.min(b, pr.bottom);
      }
      return { x: l, y: t, w: Math.max(0, rr - l), h: Math.max(0, b - t) };
    };
    const visible = (el: Element) => {
      const r = rect(el);
      return r.w > 0 && r.h > 0;
    };
    const panel = document.querySelector('section[aria-label="Subtitles"]');
    const control = document.querySelector('button[aria-label^="Turn microphone"]');
    const call = document.querySelector('section[aria-label="Call"]');
    const stages = [
      ...document.querySelectorAll('[aria-label="Pinned person"], [aria-label="Pinned screen"]'),
    ];
    return {
      panel: panel ? rect(panel) : null,
      control: control ? rect(control) : null,
      call: call ? rect(call) : null,
      videos: [...document.querySelectorAll(videoSelector)]
        .filter(visible)
        .map((el) => ({ name: el.getAttribute('aria-label') ?? '', ...rect(el) })),
      stages: stages.map(rect),
      scrollH: document.documentElement.scrollHeight - window.innerHeight,
    };
  }, VIDEO);
}

async function expectClean(page: Page, label: string) {
  const m = await measure(page);
  expect(m.panel, `${label}: panel`).not.toBeNull();
  const top = m.panel!.y;
  const bottom = m.panel!.y + m.panel!.h;
  for (const v of m.videos) {
    // The video never reaches into the panel (the sidebar tiles sit beside it, so they only
    // need to stay out of the panel's rows when they share its columns).
    const overlapsX = v.x < m.panel!.x + m.panel!.w && v.x + v.w > m.panel!.x;
    if (overlapsX) expect(v.y + v.h, `${label}: ${v.name} bottom`).toBeLessThanOrEqual(top + 1);
  }
  for (const s of m.stages) expect(s.y + s.h, `${label}: stage`).toBeLessThanOrEqual(top + 1);
  expect(bottom, `${label}: panel above controls`).toBeLessThanOrEqual(m.control!.y + 1);
  expect(m.scrollH, `${label}: page scroll`).toBeLessThanOrEqual(0);
}

test('subtitle panel never overlaps video in the real layouts', async () => {
  test.setTimeout(240_000);
  mkdirSync(outDir, { recursive: true });
  const a = await launchClient();
  const b = await launchClient();
  const c = await launchClient();
  try {
    await fakeEngine(a);
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);
    const page = a.page;
    const sizes: Array<[string, number, number]> = [
      ['640x420', 640, 420],
      ['960x676', 960, 676],
      ['max', 0, 0],
    ];
    const setSize = async (w: number, h: number) => {
      await a.app.evaluate(
        ({ BrowserWindow }, [ww, hh]) => {
          const win = BrowserWindow.getAllWindows()[0]!;
          if (ww === 0) win.maximize();
          else {
            win.unmaximize();
            win.setSize(ww!, hh!);
          }
        },
        [w, h],
      );
      await page.waitForTimeout(500);
    };
    const check = async (layout: string, sidebar: boolean) => {
      for (const [name, w, h] of sizes) {
        await setSize(w, h);
        await page.mouse.move(100, 100);
        await page.mouse.move(120, 120);
        await expect(page.getByRole('button', { name: /Turn microphone/ })).toBeVisible();
        await page.waitForTimeout(150);
        const tag = `${layout}${sidebar ? '-sidebar' : ''}-${name}`;
        await page.screenshot({ path: join(outDir, `sub-layout-${tag}.png`) });
        await expectClean(page, tag);
        // Smallest and largest panel: the video shrinks or grows, never overlapped.
        if (w === 0) continue;
        const handle = page.getByRole('separator', { name: 'Resize subtitles' });
        for (const key of ['Home', 'End']) {
          await handle.focus();
          await page.keyboard.press(key);
          await page.waitForTimeout(250);
          await page.screenshot({ path: join(outDir, `sub-layout-${tag}-${key}.png`) });
          await expectClean(page, `${tag}-${key}`);
          const m = await measure(page);
          // About 45% of the call area at most.
          expect(m.panel!.h, `${tag}-${key}: panel height`).toBeLessThanOrEqual(m.call!.h * 0.46);
        }
        await handle.dblclick();
      }
    };
    const toggleSidebar = async (open: boolean) => {
      const show = page.getByRole('button', { name: /^Show participants/ });
      const hide = page.getByRole('button', { name: /^Hide participants/ });
      if (open && (await show.count())) await show.click();
      if (!open && (await hide.count())) await hide.click();
    };

    await page.getByRole('button', { name: 'Turn subtitles on' }).click();
    await expect(page.getByRole('region', { name: 'Subtitles' })).toBeVisible({ timeout: 10_000 });

    await check('grid2', false);
    await toggleSidebar(true);
    await check('grid2', true);
    await toggleSidebar(false);

    await joinCall(c.page, 'Cara', code);
    await expect(page.getByLabel(/^(Video of |Your video)/)).toHaveCount(3, { timeout: 30_000 });
    await check('grid3', false);
    await toggleSidebar(true);
    await check('grid3', true);

    // Pinned stage (sidebar open, then closed).
    await page
      .getByRole('complementary', { name: 'Participants' })
      .getByRole('button', { name: 'Pin Bob' })
      .click();
    await expect(page.getByLabel('Pinned person')).toBeVisible();
    await check('pinned', true);
    await toggleSidebar(false);
    await check('pinned', false);
    await page.getByLabel('Pinned person').getByLabel('Video of Bob').hover();
    await page.getByRole('button', { name: 'Unpin Bob' }).click();

    // A screen share being viewed.
    await b.page.getByRole('button', { name: 'Share screen' }).dispatchEvent('click');
    const picker = b.page.getByRole('dialog', { name: 'Choose what to share' });
    await picker.locator('ul button').first().click();
    await expect(b.page.getByRole('button', { name: 'Stop sharing', pressed: true })).toBeVisible({
      timeout: 20_000,
    });
    const watch = page.getByRole('button', { name: "Watch Bob's screen" });
    await watch.click({ timeout: 3000 }).catch(() => undefined); // may already be watched
    await expect(page.getByLabel('Screen share of Bob')).toBeVisible({ timeout: 30_000 });
    await check('share', false);
    await toggleSidebar(true);
    await check('share', true);
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close(), c.app.close()]);
  }
});
