import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

const electronPath = createRequire(__filename)('electron') as string;
const appDir = join(__dirname, '..');
// Set HOSTBRIDGE_EXE to test a packaged build instead (see docs/development/SETUP.md).
const packagedExe = process.env['HOSTBRIDGE_EXE'];

export interface Client {
  app: ElectronApplication;
  page: Page;
  consoleErrors: string[];
}

/** Starts one app instance with its own user-data folder and fake camera and microphone. */
export async function launchClient(): Promise<Client> {
  const userData = mkdtempSync(join(tmpdir(), 'hostbridge-e2e-'));
  const switches = [
    `--user-data-dir=${userData}`,
    '--use-fake-device-for-media-stream', // synthetic camera and microphone
    '--use-fake-ui-for-media-stream',
  ];
  const app = await electron.launch(
    packagedExe
      ? { executablePath: packagedExe, args: switches }
      : { executablePath: electronPath, args: [appDir, ...switches] },
  );
  const page = await app.firstWindow();
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  await expect(page.getByRole('heading', { name: 'HostBridge' })).toBeVisible();

  // Test instruments, installed before the call starts: keep every peer connection and every
  // media track the app asks the browser for, so the test can inspect them.
  await page.evaluate(() => {
    const w = window as unknown as {
      __pcs: RTCPeerConnection[];
      __tracks: MediaStreamTrack[];
    };
    w.__pcs = [];
    w.__tracks = [];
    const OriginalPC = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends OriginalPC {
      constructor(...args: ConstructorParameters<typeof RTCPeerConnection>) {
        super(...args);
        w.__pcs.push(this);
      }
    };
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints);
      w.__tracks.push(...stream.getTracks());
      return stream;
    };
  });
  return { app, page, consoleErrors };
}

/** Fills the join form and joins. Without a code, creates a new room. Returns the code used. */
export async function joinCall(page: Page, name: string, code?: string): Promise<string> {
  await page.getByLabel('Your name').fill(name);
  if (code) await page.getByLabel('Room code').fill(code);
  else await page.getByRole('button', { name: 'New room' }).click();
  const used = await page.getByLabel('Room code').inputValue();
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByRole('region', { name: 'Call' })).toBeVisible({ timeout: 20_000 });
  return used;
}

type Stat = Record<string, unknown>;

/** Reads media statistics from every peer connection of a client. */
export function mediaStats(page: Page) {
  return page.evaluate(async () => {
    const w = window as unknown as { __pcs: RTCPeerConnection[] };
    const result = { audioBytes: 0, videoFrames: 0, localProtocols: [] as string[], sdp: '' };
    for (const pc of w.__pcs) {
      const report = await pc.getStats();
      const byId = new Map<string, Stat>();
      report.forEach((stat: Stat) => byId.set(String(stat['id']), stat));
      report.forEach((stat: Stat) => {
        if (stat['type'] === 'inbound-rtp') {
          if (stat['kind'] === 'audio') result.audioBytes += Number(stat['bytesReceived'] ?? 0);
          if (stat['kind'] === 'video') result.videoFrames += Number(stat['framesDecoded'] ?? 0);
        }
        if (stat['type'] === 'transport' && stat['selectedCandidatePairId']) {
          const pair = byId.get(String(stat['selectedCandidatePairId']));
          const local = pair ? byId.get(String(pair['localCandidateId'])) : undefined;
          if (local?.['protocol']) result.localProtocols.push(String(local['protocol']));
        }
      });
      result.sdp += `${pc.localDescription?.sdp ?? ''}\n${pc.remoteDescription?.sdp ?? ''}`;
    }
    return result;
  });
}
