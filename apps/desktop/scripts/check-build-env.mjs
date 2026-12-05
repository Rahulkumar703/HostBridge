// Run before a preprod or prod build: refuses to build an installer that would point at local
// services (the dev defaults) or that has no addresses at all. Usage: node check-build-env.mjs <preprod|prod>
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const mode = process.argv[2];
if (mode !== 'preprod' && mode !== 'prod') {
  console.error('check-build-env: mode must be preprod or prod');
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const values = {};
const file = join(root, `.env.${mode}`);
if (existsSync(file)) {
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(MAIN_VITE_[A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) values[m[1]] = m[2];
  }
}
for (const name of ['MAIN_VITE_API_URL', 'MAIN_VITE_LIVEKIT_URL']) {
  if (process.env[name]) values[name] = process.env[name];
}

const problems = [];
for (const name of ['MAIN_VITE_API_URL', 'MAIN_VITE_LIVEKIT_URL']) {
  const value = values[name];
  if (!value) {
    problems.push(`${name} is missing (set it in apps/desktop/.env.${mode})`);
    continue;
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    problems.push(`${name} is not a valid URL`);
    continue;
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '0.0.0.0' || host === '::1' || /^127\./.test(host)) {
    problems.push(`${name} points at this PC (${url.hostname}); an installer must not ship that`);
  }
  if (mode === 'prod' && !['https:', 'wss:'].includes(url.protocol)) {
    problems.push(`${name} must use https/wss in prod`);
  }
}
if (problems.length > 0) {
  console.error(`Refusing to build the ${mode} installer:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`check-build-env: ${mode} addresses look right`);
