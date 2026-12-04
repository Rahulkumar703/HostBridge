import { cpus, release, totalmem } from 'node:os';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom, type Client } from './helpers';

// Resource measurements for the budgets in requirement.md section 5. Opt-in: slow, and the
// numbers only mean something when nothing else heavy is running.
// Run: HOSTBRIDGE_MEASURE=1 pnpm exec playwright test -c apps/desktop/playwright.call.config.ts measure
test.skip(process.env['HOSTBRIDGE_MEASURE'] !== '1', 'Set HOSTBRIDGE_MEASURE=1 to measure');

interface ProcessSample {
  type: string;
  cpu: number;
  workingSetKb: number;
  privateKb: number;
}

async function sample(app: ElectronApplication): Promise<ProcessSample[]> {
  return app.evaluate(({ app: electronApp }) =>
    electronApp.getAppMetrics().map((metric) => ({
      type: metric.type,
      cpu: metric.cpu.percentCPUUsage,
      workingSetKb: metric.memory.workingSetSize,
      privateKb: metric.memory.privateBytes ?? 0,
    })),
  );
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const avg = (values: number[]) => (values.length ? sum(values) / values.length : 0);

/** Samples all processes of one app instance every `intervalMs` for `seconds`, after a warm-up. */
async function measure(app: ElectronApplication, label: string, seconds: number) {
  await sample(app); // resets the CPU counters
  await new Promise((resolve) => setTimeout(resolve, 6000)); // warm-up
  await sample(app);
  const totals: Array<{ memMb: number; privMb: number; cpuCore: number }> = [];
  let last: ProcessSample[] = [];
  const intervalMs = 2000;
  for (let elapsed = 0; elapsed < seconds * 1000; elapsed += intervalMs) {
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
    last = await sample(app);
    totals.push({
      memMb: sum(last.map((p) => p.workingSetKb)) / 1024,
      privMb: sum(last.map((p) => p.privateKb)) / 1024,
      cpuCore: sum(last.map((p) => p.cpu)),
    });
  }
  const cores = cpus().length;
  const result = {
    scenario: label,
    seconds,
    samples: totals.length,
    memoryWorkingSetMb: {
      avg: avg(totals.map((t) => t.memMb)),
      max: Math.max(...totals.map((t) => t.memMb)),
    },
    memoryPrivateMb: {
      avg: avg(totals.map((t) => t.privMb)),
      max: Math.max(...totals.map((t) => t.privMb)),
    },
    cpuPercentOfOneCore: {
      avg: avg(totals.map((t) => t.cpuCore)),
      max: Math.max(...totals.map((t) => t.cpuCore)),
    },
    cpuPercentOfAllCores: {
      avg: avg(totals.map((t) => t.cpuCore)) / cores,
      max: Math.max(...totals.map((t) => t.cpuCore)) / cores,
    },
    processes: last.map((p) => `${p.type}:${(p.workingSetKb / 1024).toFixed(0)}MB`).join(' '),
  };
  console.log('MEASURE ' + JSON.stringify(result));
  return result;
}

test('first resource measurements: idle, 1:1 audio, 1:1 video', async () => {
  test.setTimeout(300_000);
  const a: Client = await launchClient();
  const b: Client = await launchClient();
  try {
    console.log(
      'MEASURE-ENV ' +
        JSON.stringify({
          cpu: cpus()[0]?.model.trim(),
          logicalCores: cpus().length,
          ramGb: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
          windows: release(),
        }),
    );

    // 1. App open on the join screen, window visible (hidden-window mode arrives in M3).
    await measure(a.app, 'idle, join screen, window visible', 20);

    // 2. 1:1 call with both cameras off: audio only.
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);
    for (const client of [a, b]) {
      await client.page.getByRole('button', { name: 'Turn camera off' }).click();
      await expect(client.page.getByRole('button', { name: 'Turn camera on' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    }
    await measure(a.app, '1:1 audio call (cameras off)', 30);

    // 3. 1:1 call with both cameras on (720p synthetic camera, one remote video decoded).
    for (const client of [a, b]) {
      await client.page.getByRole('button', { name: 'Turn camera on' }).click();
      await expect(client.page.getByRole('button', { name: 'Turn camera off' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }
    const video = a.page.getByLabel('Video of Bob').locator('video');
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth), {
        timeout: 20_000,
      })
      .toBeGreaterThan(0);
    await measure(a.app, '1:1 video call (cameras on)', 30);
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});

test('viewer resource use with 1, 2 and 3 simultaneous shares (4 app instances)', async () => {
  test.setTimeout(420_000);
  const viewer = await launchClient();
  const sharers = [await launchClient(), await launchClient(), await launchClient()];
  const all = [viewer, ...sharers];
  try {
    console.log(
      'MEASURE-ENV ' +
        JSON.stringify({
          cpu: cpus()[0]?.model.trim(),
          logicalCores: cpus().length,
          ramGb: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
          windows: release(),
        }),
    );
    const code = await ownerCreatesRoom(viewer.page, 'Viewer');
    const names = ['Sharer1', 'Sharer2', 'Sharer3'];
    for (const [i, s] of sharers.entries()) await joinCall(s.page, names[i]!, code);
    await expect(viewer.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(4, {
      timeout: 30_000,
    });

    const share = async (page: Page) => {
      await page.getByRole('button', { name: 'Share screen' }).dispatchEvent('click');
      const picker = page.getByRole('dialog', { name: 'Choose what to share' });
      await picker.locator('ul button').first().click({ timeout: 15_000 });
      await expect(page.getByRole('button', { name: 'Stop sharing', pressed: true })).toBeVisible({
        timeout: 20_000,
      });
    };
    const playing = async (name: string) => {
      const video = viewer.page.getByLabel(`Screen share of ${name}`).locator('video');
      await expect
        .poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth), { timeout: 30_000 })
        .toBeGreaterThan(0);
    };
    const stopAllWatching = async () => {
      while ((await viewer.page.getByRole('button', { name: 'Stop watching' }).count()) > 0) {
        await viewer.page.getByRole('button', { name: 'Stop watching' }).first().click();
      }
    };

    await share(sharers[0]!.page);
    await playing('Sharer1'); // first share is auto-watched
    await measure(viewer.app, 'group of 4 (cameras on), 1 share viewed', 30);

    await share(sharers[1]!.page);
    await viewer.page.getByRole('button', { name: "Watch Sharer2's screen" }).click();
    await playing('Sharer2');
    await measure(viewer.app, 'group of 4 (cameras on), 2 shares published, 2 viewed', 30);

    await share(sharers[2]!.page);
    await expect(viewer.page.getByRole('button', { name: "Watch Sharer3's screen" })).toBeVisible({
      timeout: 30_000,
    });
    await measure(
      viewer.app,
      '3 shares published, 2 viewed (viewer cap is 2), third is an offer only',
      30,
    );

    await stopAllWatching();
    await measure(viewer.app, '3 shares published, 0 viewed', 30);
  } finally {
    await Promise.allSettled(all.map((c) => c.app.close()));
  }
});
