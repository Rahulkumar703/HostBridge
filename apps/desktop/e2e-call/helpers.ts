import { mkdtempSync, writeFileSync } from 'node:fs';
import { cleanLocalDatabase } from './global-setup';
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

/** Saved settings for a test. No auto copy: the clipboard belongs to the person at this PC. */
export const writeTestSettings = (userData: string, settings: object): void =>
  writeFileSync(
    join(userData, 'window-settings.json'),
    JSON.stringify({ subtitlePrefs: { autoCopyLines: false }, ...settings }),
  );

/** Starts one app instance with its own user-data folder and fake camera and microphone. */
export async function launchClient(
  options: { extraArgs?: string[]; prepareUserData?: (userData: string) => void } = {},
): Promise<Client> {
  const userData = mkdtempSync(join(tmpdir(), 'hostbridge-e2e-'));
  writeTestSettings(userData, {});
  options.prepareUserData?.(userData);
  const switches = [
    ...(options.extraArgs ?? []),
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

/** Joins an existing room as a guest: name and code. Returns the code. */
export async function joinCall(page: Page, name: string, code: string): Promise<string> {
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Room code').fill(code);
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Call' })).toBeVisible({ timeout: 20_000 });
  return code;
}

/** Creates an account through the screens (test accounts use e2e- emails, see global-setup). */
export async function registerAccount(page: Page, name: string): Promise<void> {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.getByRole('button', { name: 'Sign in to create rooms' }).click();
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Your name', { exact: true }).last().fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('an-e2e-test-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByLabel(`Signed in as ${name}`)).toBeVisible({ timeout: 20_000 });
}

/** Signs in as a new account, creates a room and joins it. Returns the room code. */
export async function ownerCreatesRoom(page: Page, name: string): Promise<string> {
  await cleanLocalDatabase(); // registration is rate limited per run; start each test fresh
  await registerAccount(page, name);
  await page.getByRole('button', { name: 'Create room' }).click();
  const call = page.getByRole('region', { name: 'Call' });
  await expect(call).toBeVisible({ timeout: 20_000 });
  return (await call.locator('.select-all').innerText()).trim();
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
