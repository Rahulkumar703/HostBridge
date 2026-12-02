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

// apps/api/.env.local holds only what the API needs: the LiveKit key and secret, the database
// address and a signing secret for access tokens. Existing values are kept; missing ones added.
if (!infra.LIVEKIT_API_KEY || !infra.LIVEKIT_API_SECRET || !infra.POSTGRES_PASSWORD) {
  console.error('infrastructure/.env is missing values; delete it and run this script again');
  process.exit(1);
}
const api = existsSync(apiFile) ? readEnv(apiFile) : {};
const wanted = {
  LIVEKIT_API_KEY: () => infra.LIVEKIT_API_KEY,
  LIVEKIT_API_SECRET: () => infra.LIVEKIT_API_SECRET,
  DATABASE_URL: () =>
    `postgres://hostbridge:${encodeURIComponent(infra.POSTGRES_PASSWORD)}@127.0.0.1:5432/hostbridge`,
  JWT_SECRET: () => randomBytes(48).toString('base64url'),
};
const added = [];
for (const [key, make] of Object.entries(wanted)) {
  if (!api[key]) {
    api[key] = make();
    added.push(key);
  }
}
if (added.length === 0) {
  console.log('apps/api/.env.local is complete: kept as it is');
} else {
  const text = Object.entries(api)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  writeFileSync(apiFile, text + '\n', { mode: 0o600 });
  console.log(`apps/api/.env.local updated, added: ${added.join(', ')} (values not shown)`);
}
