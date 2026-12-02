// Creates the local development secrets. Run: pnpm setup:env
//   infrastructure/.env   Docker services (Postgres password, LiveKit key and secret)
//   apps/api/.env.local   the API only: just the LiveKit key and secret (least privilege)
// Never prints a secret and never overwrites an existing file.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const infraFile = join(root, 'infrastructure', '.env');
const apiFile = join(root, 'apps', 'api', '.env.local');

function readEnv(file) {
  const values = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) values[match[1]] = match[2];
  }
  return values;
}

let infra;
if (existsSync(infraFile)) {
  infra = readEnv(infraFile);
  console.log('infrastructure/.env exists: kept as it is');
} else {
  infra = {
    POSTGRES_PASSWORD: randomBytes(24).toString('base64url'),
    LIVEKIT_API_KEY: 'hb' + randomBytes(6).toString('hex'),
    LIVEKIT_API_SECRET: randomBytes(32).toString('base64url'),
  };
  const text = Object.entries(infra)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  writeFileSync(infraFile, text + '\n', { mode: 0o600 });
  console.log('infrastructure/.env created with generated values (not shown)');
}

if (existsSync(apiFile)) {
  console.log('apps/api/.env.local exists: kept as it is');
} else if (!infra.LIVEKIT_API_KEY || !infra.LIVEKIT_API_SECRET) {
  console.error(
    'infrastructure/.env has no LiveKit key and secret; cannot create apps/api/.env.local',
  );
  process.exitCode = 1;
} else {
  writeFileSync(
    apiFile,
    `LIVEKIT_API_KEY=${infra.LIVEKIT_API_KEY}\nLIVEKIT_API_SECRET=${infra.LIVEKIT_API_SECRET}\n`,
    { mode: 0o600 },
  );
  console.log('apps/api/.env.local created with the LiveKit key and secret only (not shown)');
}
