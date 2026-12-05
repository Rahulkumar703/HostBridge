import { cpus, freemem, release, totalmem } from 'node:os';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom, type Client } from './helpers';

// M4 measurements against requirement.md section 5.1. Opt-in and slow.
// Run: HOSTBRIDGE_MEASURE=1 [HOSTBRIDGE_MEASURE_PEERS=8] pnpm exec playwright test \
//   -c apps/desktop/playwright.call.config.ts measure-m4
// Stop the Docker app services you do not need first (the LiveKit server must stay up).
test.skip(process.env['HOSTBRIDGE_MEASURE'] !== '1', 'Set HOSTBRIDGE_MEASURE=1 to measure');

const PEERS = Number(process.env['HOSTBRIDGE_MEASURE_PEERS'] ?? '8');

interface ProcessSample {
  type: string;
  cpu: number;
  workingSetKb: number;
  privateKb: number;
}

async function sample(app: ElectronApplication): Promise<ProcessSample[]> {
  return app.evaluate(({ app: electronApp }) =>
    electronApp.getAppMetrics().map((m) => ({
      type: m.type,
      cpu: m.cpu.percentCPUUsage,
      workingSetKb: m.memory.workingSetSize,
      privateKb: m.memory.privateBytes ?? 0,
    })),
  );
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const avg = (values: number[]) => (values.length ? sum(values) / values.length : 0);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function measure(app: ElectronApplication, label: string, seconds: number) {
  await sample(app);
  await wait(6000);
  await sample(app);
  const rows: Array<{ ws: number; priv: number; cpu: number }> = [];
  let last: ProcessSample[] = [];
  for (let t = 0; t < seconds * 1000; t += 2000) {
    await wait(2000);
    last = await sample(app);
    rows.push({
      ws: sum(last.map((p) => p.workingSetKb)) / 1024,
      priv: sum(last.map((p) => p.privateKb)) / 1024,
      cpu: sum(last.map((p) => p.cpu)),
    });
  }
  const cores = cpus().length;
  const result = {
    scenario: label,
    samples: rows.length,
    privateMb: { avg: avg(rows.map((r) => r.priv)), max: Math.max(...rows.map((r) => r.priv)) },
    workingSetMb: { avg: avg(rows.map((r) => r.ws)), max: Math.max(...rows.map((r) => r.ws)) },
    cpuOfOneCore: { avg: avg(rows.map((r) => r.cpu)), max: Math.max(...rows.map((r) => r.cpu)) },
    cpuOfAllCores: {
      avg: avg(rows.map((r) => r.cpu)) / cores,
      max: Math.max(...rows.map((r) => r.cpu)) / cores,
    },
    perProcessPrivateMb: last.map((p) => `${p.type}:${(p.privateKb / 1024).toFixed(0)}`).join(' '),
  };
  console.log('MEASURE ' + JSON.stringify(result));
  return result;
}

function env() {
  console.log(
    'MEASURE-ENV ' +
      JSON.stringify({
        cpu: cpus()[0]?.model.trim(),
        logicalCores: cpus().length,
        ramGb: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
        freeRamGbAtStart: Math.round((freemem() / 1024 ** 3) * 10) / 10,
        windows: release(),
        peers: PEERS,
      }),
  );
}

const hide = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.hide());

test('idle, window hidden, no call', async () => {
  test.setTimeout(120_000);
  env();
  const a = await launchClient();
  try {
    await hide(a.app);
    await measure(a.app, 'idle, window hidden, no call (budget 200 MB, <1%)', 30);
  } finally {
    await a.app.close();
  }
});

test('group call with 3 shares: viewer visible and hidden, plus all instances total', async () => {
  test.setTimeout(900_000);
  env();
  const clients: Client[] = [];
  try {
    const viewer = await launchClient();
    clients.push(viewer);
    const code = await ownerCreatesRoom(viewer.page, 'Viewer');
    for (let i = 1; i < PEERS; i++) {
      const peer = await launchClient();
      clients.push(peer);
      await joinCall(peer.page, `Peer${i}`, code);
    }
    await expect(viewer.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(PEERS, {
      timeout: 60_000,
    });
    const sharers = clients.slice(1, 4);
    const share = async (page: Page) => {
      await page.getByRole('button', { name: 'Share screen' }).dispatchEvent('click');
      const picker = page.getByRole('dialog', { name: 'Choose what to share' });
      await picker.locator('ul button').first().click({ timeout: 15_000 });
      await expect(page.getByRole('button', { name: 'Stop sharing', pressed: true })).toBeVisible({
        timeout: 20_000,
      });
    };
    await share(sharers[0]!.page);
    await expect
      .poll(
        () =>
          viewer.page
            .getByLabel('Screen share of Peer1')
            .locator('video')
            .evaluate((el: HTMLVideoElement) => el.videoWidth),
        { timeout: 30_000 },
      )
      .toBeGreaterThan(0);
    await measure(
      viewer.app,
      `${PEERS} in room, cameras on, 1 share viewed (budget 700 MB, <25%)`,
      30,
    );

    await share(sharers[1]!.page);
    await share(sharers[2]!.page);
    await expect(viewer.page.getByRole('button', { name: "Watch Peer3's screen" })).toBeVisible({
      timeout: 30_000,
    });
    await viewer.page.getByRole('button', { name: "Watch Peer2's screen" }).click();
    await measure(viewer.app, `${PEERS} in room, 3 shares published, 2 viewed (worst case)`, 30);

    // Whole-machine view: every app instance at the same moment (private MB, one sample).
    const all = await Promise.all(clients.map((c) => sample(c.app)));
    console.log(
      'MEASURE-ALL ' +
        JSON.stringify({
          instances: clients.length,
          privateMbPerInstance: all.map((s) => Math.round(sum(s.map((p) => p.privateKb)) / 1024)),
          privateMbTotal: Math.round(sum(all.map((s) => sum(s.map((p) => p.privateKb)))) / 1024),
          freeRamGbNow: Math.round((freemem() / 1024 ** 3) * 10) / 10,
        }),
    );

    // Viewer window hidden: video decode should stop, audio continues (requirement 5.3).
    await hide(viewer.app);
    await measure(viewer.app, `${PEERS} in room, 3 shares published, viewer window HIDDEN`, 30);
  } finally {
    await Promise.allSettled(clients.map((c) => c.app.close()));
  }
});
