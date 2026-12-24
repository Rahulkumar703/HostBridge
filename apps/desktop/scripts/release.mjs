// Publishes the installer that a pack:win:preprod / pack:win:prod build made as a GitHub release, so
// installed apps can auto-update. It uploads exactly what the updater needs: the installer, its
// .blockmap and the channel file (preprod.yml or latest.yml). Run from apps/desktop.
//
//   node scripts/release.mjs <preprod|prod> [--dry-run] [--force] [--signed]
//
// - No build here: run pack:win:<mode> first (the pnpm release:<mode> script does both).
// - The release is `v<version from package.json>`. It is created when missing; when it exists only the
//   missing files are added. --force replaces files that already exist.
// - --signed (the signed GitHub Actions release, ADR-0032) adds the code signing policy that
//   SignPath requires to the release text.
// - Needs the GitHub CLI (`gh auth login` once). No token is ever stored in this repo.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdtempSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const mode = process.argv[2];
const dryRun = process.argv.includes('--dry-run');
const force = process.argv.includes('--force');
const signed = process.argv.includes('--signed');
const CHANNELS = {
  preprod: { dir: 'release-preprod', yml: 'preprod.yml' },
  prod: { dir: 'release-prod', yml: 'latest.yml' },
};
if (!CHANNELS[mode]) fail('mode must be preprod or prod');

/** Text SignPath Foundation requires on every release page (ADR-0032; README "Code signing policy"). */
const SIGNING_POLICY = [
  'Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).',
  'Code signing policy and privacy: https://github.com/Rahulkumar703/HostBridge#code-signing-policy',
].join('\n');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { dir, yml } = CHANNELS[mode];
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const tag = `v${version}`;

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
}

// 1. The build output must be for this version (a stale build must never be published).
const ymlPath = join(root, dir, yml);
if (!existsSync(ymlPath)) fail(`${join(dir, yml)} not found. Run pnpm pack:win:${mode} first.`);
const ymlText = readFileSync(ymlPath, 'utf8');
const ymlVersion = /^version:\s*(\S+)/m.exec(ymlText)?.[1];
const ymlPathField = /^path:\s*(\S+)/m.exec(ymlText)?.[1];
const ymlSha = /^sha512:\s*(\S+)/m.exec(ymlText)?.[1];
if (ymlVersion !== version) {
  fail(`${yml} is for version ${ymlVersion}, package.json says ${version}. Build again.`);
}
if (!ymlPathField || !ymlSha) fail(`${yml} has no path or sha512.`);

// 2. The files, named exactly as the yml says (older builds made names with spaces).
function findBuilt(name) {
  for (const candidate of [name, name.replaceAll('-', ' ')]) {
    const full = join(root, dir, candidate);
    if (existsSync(full)) return full;
  }
  return null;
}
const exe = findBuilt(ymlPathField);
if (!exe) fail(`installer ${ymlPathField} not found in ${dir}.`);
const blockmap = findBuilt(`${ymlPathField}.blockmap`);

const sha512 = await new Promise((resolve, reject) => {
  const hash = createHash('sha512');
  createReadStream(exe)
    .on('data', (chunk) => hash.update(chunk))
    .on('end', () => resolve(hash.digest('base64')))
    .on('error', reject);
});
if (sha512 !== ymlSha) fail(`the installer does not match ${yml} (checksum). Build again.`);

const stage = mkdtempSync(join(tmpdir(), 'hostbridge-release-'));
const files = [
  { name: ymlPathField, from: exe },
  ...(blockmap ? [{ name: `${ymlPathField}.blockmap`, from: blockmap }] : []),
  { name: yml, from: ymlPath },
].map((f) => {
  const to = join(stage, f.name);
  copyFileSync(f.from, to);
  return { ...f, to, size: statSync(to).size };
});

// 3. The GitHub CLI (it may not be on PATH in every shell).
function gh(args, options = {}) {
  const candidates = ['gh', 'C:\\Program Files\\GitHub CLI\\gh.exe'];
  for (const bin of candidates) {
    const result = spawnSync(bin, args, { encoding: 'utf8', cwd: root, ...options });
    if (result.error?.code === 'ENOENT') continue;
    return result;
  }
  fail('the GitHub CLI (gh) was not found. Install it and run: gh auth login');
}
const owner = /^\s*owner:\s*(\S+)/m.exec(
  readFileSync(join(root, 'electron-builder.yml'), 'utf8'),
)?.[1];
const repoName = /^\s*repo:\s*(\S+)/m.exec(
  readFileSync(join(root, 'electron-builder.yml'), 'utf8'),
)?.[1];
if (!owner || !repoName) fail('publish owner/repo not found in electron-builder.yml.');
const repo = `${owner}/${repoName}`;

if (gh(['auth', 'status']).status !== 0) fail('not signed in to GitHub. Run: gh auth login');

const view = gh(['release', 'view', tag, '--repo', repo, '--json', 'assets,isDraft,isPrerelease']);
const existing = view.status === 0 ? JSON.parse(view.stdout) : null;

console.log(`Release ${tag} on ${repo} (${mode}, channel file ${yml})`);
if (existing?.isDraft || existing?.isPrerelease) {
  console.log('  warning: the release is a draft or pre-release; the updater ignores those.');
}
const remote = new Map((existing?.assets ?? []).map((a) => [a.name, a]));
const upload = [];
for (const f of files) {
  const there = remote.get(f.name);
  if (!there) {
    console.log(`  add      ${f.name} (${f.size} bytes)`);
    upload.push(f);
  } else if (force) {
    console.log(`  replace  ${f.name}`);
    upload.push(f);
  } else if (there.size !== f.size) {
    fail(`${f.name} is on the release with a different size. Use --force to replace it.`);
  } else {
    console.log(`  keep     ${f.name} (already there, same size)`);
  }
}
if (upload.length === 0) {
  console.log('Nothing to upload.');
  process.exit(0);
}
if (dryRun) {
  console.log('Dry run: nothing was uploaded.');
  process.exit(0);
}

const paths = upload.map((f) => f.to);
const result = existing
  ? gh(['release', 'upload', tag, ...paths, '--repo', repo, ...(force ? ['--clobber'] : [])], {
      stdio: 'inherit',
    })
  : gh(
      [
        'release',
        'create',
        tag,
        ...paths,
        '--repo',
        repo,
        '--title',
        `HostBridge ${version}`,
        '--notes',
        signed
          ? `HostBridge ${version} (${mode}).\n\n${SIGNING_POLICY}`
          : `HostBridge ${version} (${mode}).`,
        '--latest',
        // The workflow passes the commit it built, so the tag lands on that commit (release.md).
        ...(process.env.RELEASE_TARGET ? ['--target', process.env.RELEASE_TARGET] : []),
      ],
      { stdio: 'inherit' },
    );
if (result.status !== 0) fail('gh failed (see above).');
console.log(`Published: https://github.com/${repo}/releases/tag/${tag}`);
