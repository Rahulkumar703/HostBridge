// Checks that a built NSIS installer will be able to auto-update (ADR-0032): the app inside it
// has resources/app-update.yml, for the expected channel, and with the expected publisher name
// (electron-updater then accepts only updates signed by that publisher).
//   node scripts/check-installer.mjs <installer.exe> <channel> <publisher name>
// Windows only: it reads the app archive inside the installer with Windows' own tar (bsdtar).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const SEVEN_ZIP = Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);

/** Problems with an app-update.yml text; an empty list means it is fine. */
export function updateConfigProblems(text, { channel, publisher }) {
  const problems = [];
  if (!/^provider:\s*github\s*$/m.test(text)) problems.push('provider is not github');
  if (!new RegExp(`^channel:\\s*${channel}\\s*$`, 'm').test(text)) {
    problems.push(`channel is not ${channel}`);
  }
  const list = /^publisherName:\s*\r?\n((?:\s+-\s+.*\r?\n?)+)/m.exec(text)?.[1] ?? '';
  const names = [...list.matchAll(/^\s+-\s+(.+?)\s*$/gm)].map((m) =>
    m[1].replace(/^['"]|['"]$/g, ''),
  );
  if (!names.includes(publisher)) problems.push(`publisherName does not list ${publisher}`);
  return problems;
}

/** The app's app-update.yml, read from inside the installer. */
export function readUpdateConfig(installer) {
  const data = readFileSync(installer);
  const at = data.indexOf(SEVEN_ZIP);
  if (at < 0) throw new Error('no app archive found in the installer');
  const work = mkdtempSync(join(tmpdir(), 'hb-installer-'));
  writeFileSync(join(work, 'app.7z'), data.subarray(at));
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const result = spawnSync(tar, ['-xf', 'app.7z', 'resources/app-update.yml'], {
    cwd: work,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(
      `the app inside the installer has no resources/app-update.yml (${result.stderr.trim()})`,
    );
  }
  return readFileSync(join(work, 'resources', 'app-update.yml'), 'utf8');
}

function main() {
  const [installer, channel, publisher] = process.argv.slice(2);
  if (!installer || !channel || !publisher) {
    throw new Error('usage: check-installer.mjs <installer.exe> <channel> <publisher name>');
  }
  const problems = updateConfigProblems(readUpdateConfig(installer), { channel, publisher });
  if (problems.length > 0) throw new Error(problems.join('; '));
  console.log(`installer OK: app-update.yml for channel ${channel}, publisher ${publisher}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`check-installer: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
