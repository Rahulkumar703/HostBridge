// Points the preprod setup at one host address (usually this PC's Tailscale IP) in every env file
// that needs it, so nothing is edited by hand when the address changes.
//   node scripts/set-host.mjs [address] [--dry-run]
// No address: uses `tailscale ip -4`. Writes (creates if missing, keeps other lines):
//   apps/desktop/.env.preprod     MAIN_VITE_API_URL, MAIN_VITE_LIVEKIT_URL   (needs a desktop rebuild)
//   apps/api/.env.preprod         HOSTBRIDGE_ENV, LIVEKIT_URL, API_HOST      (needs an API restart)
//   infrastructure/.env.preprod   LIVEKIT_NODE_IP, LIVEKIT_BIND, API_BIND, LIVEKIT_PUBLIC_URL
// Only addresses are written, never secrets. Everyone who clones the repo can run it with their own IP.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const API_PORT = 8787;
const LIVEKIT_PORT = 7880;

/** A host that is an IPv4 address or a plain host name (no scheme, port or path). */
export function validateHost(value) {
  const host = String(value ?? '').trim();
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    if (ipv4.slice(1).every((part) => Number(part) <= 255)) return host;
    throw new Error(`"${host}" is not a valid IPv4 address`);
  }
  if (/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(host)) return host;
  throw new Error(`"${host}" is not a valid IP address or host name (no http://, port or path)`);
}

/** The values each file needs for one host. */
export function buildTargets(host) {
  return [
    {
      file: 'apps/desktop/.env.preprod',
      values: {
        MAIN_VITE_API_URL: `http://${host}:${API_PORT}`,
        MAIN_VITE_LIVEKIT_URL: `ws://${host}:${LIVEKIT_PORT}`,
      },
    },
    {
      file: 'apps/api/.env.preprod',
      values: {
        HOSTBRIDGE_ENV: 'preprod',
        LIVEKIT_URL: `ws://${host}:${LIVEKIT_PORT}`,
        API_HOST: '0.0.0.0',
      },
    },
    {
      file: 'infrastructure/.env.preprod',
      values: {
        LIVEKIT_NODE_IP: host,
        LIVEKIT_BIND: host,
        API_BIND: host,
        LIVEKIT_PUBLIC_URL: `ws://${host}:${LIVEKIT_PORT}`,
      },
    },
  ];
}

/** Sets KEY=value lines in env text: replaces existing keys, appends missing ones, keeps the rest. */
export function applyValues(text, values) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text === '' ? [] : text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const remaining = new Map(Object.entries(values));
  const out = lines.map((line) => {
    const key = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1];
    if (key !== undefined && remaining.has(key)) {
      const value = remaining.get(key);
      remaining.delete(key);
      return `${key}=${value}`;
    }
    return line;
  });
  for (const [key, value] of remaining) out.push(`${key}=${value}`);
  return out.join(eol) + eol;
}

function detectTailscaleIp() {
  const result = spawnSync('tailscale', ['ip', '-4'], { encoding: 'utf8', shell: false });
  const ip = result.status === 0 ? result.stdout.split(/\r?\n/)[0]?.trim() : '';
  if (!ip) {
    throw new Error(
      'No address given and `tailscale ip -4` gave nothing (is Tailscale installed and connected?). ' +
        'Run: pnpm host:set <ip>',
    );
  }
  return ip;
}

/** Writes (or, with dryRun, only reports) the address into the three env files under root. */
export function setHost(root, host, { dryRun = false } = {}) {
  const changes = [];
  for (const { file, values } of buildTargets(host)) {
    const path = join(root, file);
    const before = existsSync(path) ? readFileSync(path, 'utf8') : '';
    const after = applyValues(before, values);
    const state = before === '' ? 'created' : before === after ? 'unchanged' : 'updated';
    if (!dryRun && state !== 'unchanged') {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, after);
    }
    changes.push({ file, state });
  }
  return changes;
}

function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const positional = args.filter((arg) => !arg.startsWith('--'));
  try {
    const host = validateHost(positional[0] ?? detectTailscaleIp());
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const changes = setHost(root, host, { dryRun });
    console.log(`Host address: ${host}${dryRun ? ' (dry run, nothing written)' : ''}`);
    for (const { file, state } of changes) console.log(`  ${state.padEnd(9)} ${file}`);
    console.log('\nNext (only what you need):');
    console.log('  Docker services : pnpm services:up:preprod');
    console.log(
      '  Desktop app     : pnpm --filter @hostbridge/desktop pack:win:preprod  (or pnpm dev:preprod for the API)',
    );
    console.log('  No rebuild?     : type this address in the app under Settings > Server.');
  } catch (error) {
    console.error(`set-host: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
