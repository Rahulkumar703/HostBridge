// Stop hook: completion verification. Runs `pnpm typecheck` once at the end of a turn, only if
// TypeScript or config files under apps/ or packages/ changed since the last passing check.
// Exit 2 sends the errors back to Claude so it fixes them; it never loops (stop_hook_active).
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } = require('node:fs');
const path = require('node:path');

let raw = '';
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  let input = {};
  try {
    input = JSON.parse(raw);
  } catch {
    // no input: carry on
  }
  if (input.stop_hook_active) process.exit(0); // already continued once because of this hook

  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  if (!existsSync(path.join(root, 'node_modules'))) process.exit(0); // dependencies not installed

  const status = spawnSync('git', ['status', '--porcelain', '--', 'apps', 'packages'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (status.status !== 0) process.exit(0);

  const changed = status.stdout
    .split('\n')
    .map((line) => line.slice(3).trim().replace(/^"|"$/g, ''))
    .filter((f) => /\.(ts|tsx|mts)$|(^|\/)(tsconfig[^/]*\.json|package\.json)$/.test(f));
  if (changed.length === 0) process.exit(0);

  const hash = createHash('sha1');
  for (const f of changed.sort()) {
    try {
      const s = statSync(path.join(root, f));
      hash.update(`${f}:${s.size}:${s.mtimeMs};`);
    } catch {
      hash.update(`${f}:deleted;`);
    }
  }
  const fingerprint = hash.digest('hex');

  const cacheDir = path.join(root, '.claude', '.cache');
  const cacheFile = path.join(cacheDir, 'typecheck-ok');
  if (existsSync(cacheFile) && readFileSync(cacheFile, 'utf8').trim() === fingerprint) process.exit(0);

  const result = spawnSync('pnpm', ['typecheck'], {
    cwd: root,
    shell: true,
    encoding: 'utf8',
    timeout: 240000,
  });
  if (result.error || result.status === null) {
    console.error('Type check could not run (' + (result.error?.message ?? 'timeout') + '); skipped.');
    process.exit(0); // an environment problem must not trap the session
  }
  if (result.status === 0) {
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(cacheFile, fingerprint);
    process.exit(0);
  }

  const tail = `${result.stdout}\n${result.stderr}`.trim().split('\n').slice(-40).join('\n');
  console.error('Type check failed after your changes. Fix these errors before finishing:\n' + tail);
  process.exit(2);
});
