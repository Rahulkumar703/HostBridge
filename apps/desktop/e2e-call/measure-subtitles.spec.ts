import { cpSync, mkdirSync } from 'node:fs';
import { cpus, freemem, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { expect, test, type ElectronApplication } from '@playwright/test';
import { joinCall, launchClient, ownerCreatesRoom } from './helpers';

// Subtitles on vs off, 1:1 audio call (ADR-0016 budget: +150 MB private memory, one core at 25%).
// Run: HOSTBRIDGE_MEASURE_SUBTITLES=1 HOSTBRIDGE_MODEL_DIR=<folder with the 4 model files plus silero_vad.onnx> \
//   HOSTBRIDGE_SPEECH_WAV=<16 kHz mono wav> pnpm exec playwright test \
//   -c apps/desktop/playwright.call.config.ts measure-subtitles
// Peer B publishes the wav as its microphone (Chromium fake capture file); A listens and is measured.
test.skip(
  process.env['HOSTBRIDGE_MEASURE_SUBTITLES'] !== '1',
  'Set HOSTBRIDGE_MEASURE_SUBTITLES=1 to measure',
);

const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const avg = (v: number[]) => (v.length ? sum(v) / v.length : 0);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sample(app: ElectronApplication) {
  return app.evaluate(({ app: a }) =>
    a.getAppMetrics().map((m) => ({
      type: m.type,
      cpu: m.cpu.percentCPUUsage,
      ws: m.memory.workingSetSize,
      priv: m.memory.privateBytes ?? 0,
    })),
  );
}

async function measure(app: ElectronApplication, label: string, seconds: number) {
  await sample(app);
  await wait(6000);
  await sample(app);
  const rows: Array<{ ws: number; priv: number; cpu: number }> = [];
  let last: Awaited<ReturnType<typeof sample>> = [];
  for (let t = 0; t < seconds * 1000; t += 2000) {
    await wait(2000);
    last = await sample(app);
    rows.push({
      ws: sum(last.map((p) => p.ws)) / 1024,
      priv: sum(last.map((p) => p.priv)) / 1024,
      cpu: sum(last.map((p) => p.cpu)),
    });
  }
  const result = {
    scenario: label,
    samples: rows.length,
    privateMb: { avg: avg(rows.map((r) => r.priv)), max: Math.max(...rows.map((r) => r.priv)) },
    workingSetMb: { avg: avg(rows.map((r) => r.ws)), max: Math.max(...rows.map((r) => r.ws)) },
    cpuOneCore: { avg: avg(rows.map((r) => r.cpu)), max: Math.max(...rows.map((r) => r.cpu)) },
    cpuAllCores: {
      avg: avg(rows.map((r) => r.cpu)) / cpus().length,
      max: Math.max(...rows.map((r) => r.cpu)) / cpus().length,
    },
    perProcessPrivateMb: last.map((p) => `${p.type}:${(p.priv / 1024).toFixed(0)}`).join(' '),
    perProcessCpu: last.map((p) => `${p.type}:${p.cpu.toFixed(1)}`).join(' '),
  };
  console.log('MEASURE ' + JSON.stringify(result));
}

test('1:1 audio call, subtitles off then on, real speech from the peer', async () => {
  test.setTimeout(400_000);
  const modelDir = process.env['HOSTBRIDGE_MODEL_DIR'];
  const wav = process.env['HOSTBRIDGE_SPEECH_WAV'];
  if (!modelDir || !wav) throw new Error('Set HOSTBRIDGE_MODEL_DIR and HOSTBRIDGE_SPEECH_WAV');
  console.log(
    'MEASURE-ENV ' +
      JSON.stringify({
        cpu: cpus()[0]?.model.trim(),
        logicalCores: cpus().length,
        ramGb: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
        freeRamGbAtStart: Math.round((freemem() / 1024 ** 3) * 10) / 10,
        windows: release(),
      }),
  );
  const a = await launchClient({
    prepareUserData: (userData) => {
      const target = join(userData, 'models', 'subtitles-parakeet-110m');
      mkdirSync(target, { recursive: true });
      cpSync(modelDir, target, { recursive: true });
    },
  });
  const b = await launchClient({ extraArgs: [`--use-file-for-fake-audio-capture=${wav}`] });
  try {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2, { timeout: 60_000 });
    // 1:1 audio: cameras off on both sides.
    for (const c of [a, b]) {
      const cam = c.page.getByRole('button', { name: /Turn camera off/ });
      if (await cam.count()) await cam.click();
    }
    await wait(3000);
    await measure(a.app, '1:1 audio, subtitles OFF (budget 300 MB, 5%)', 30);

    await a.page.getByRole('button', { name: 'Subtitle sources' }).click();
    await a.page.getByRole('switch', { name: "People's voices" }).click();
    await a.page.keyboard.press('Escape');
    await a.page.getByRole('button', { name: 'Turn subtitles on' }).click();
    const bar = a.page.getByRole('region', { name: 'Subtitles' });
    await expect(bar).toBeVisible();
    const t0 = Date.now();
    const firstLine = bar.locator('li').first();
    await expect(firstLine).toBeVisible({ timeout: 120_000 });
    console.log('MEASURE-FIRST-TEXT-SECONDS ' + (Date.now() - t0) / 1000);
    console.log('MEASURE-TEXT ' + JSON.stringify(await bar.locator('li p').allInnerTexts()));
    await measure(a.app, '1:1 audio, subtitles ON, peer speaking looped wav', 40);
    console.log('MEASURE-TEXT-AFTER ' + JSON.stringify(await bar.locator('li p').allInnerTexts()));

    // Probe the copy channel directly: lengths 64 and 65 (copyTextSchema limit).
    for (const n of [64, 65]) {
      const outcome = await a.page.evaluate(
        (len) =>
          (window as unknown as { hostbridge: { copyText(t: string): Promise<void> } }).hostbridge
            .copyText('x'.repeat(len))
            .then(
              () => 'ok',
              () => 'rejected',
            ),
        n,
      );
      console.log(`MEASURE-COPY-PROBE length ${n}: ${outcome}`);
    }
    await a.app.evaluate(({ clipboard }) => clipboard.writeText('SENTINEL'));
    await bar
      .getByRole('button', { name: /^Copy line from/ })
      .first()
      .click();
    await expect
      .poll(() => a.app.evaluate(({ clipboard }) => clipboard.readText()))
      .toContain('Bob');
    console.log(
      'MEASURE-CLIPBOARD ' +
        JSON.stringify(await a.app.evaluate(({ clipboard }) => clipboard.readText())),
    );
  } finally {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  }
});
