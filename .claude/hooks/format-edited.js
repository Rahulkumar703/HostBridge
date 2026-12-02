// PostToolUse hook (Edit|Write): formats the edited file with the project's Prettier.
// Cheap (one file), silent, and never blocks. Files in .prettierignore are skipped by Prettier.
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');

let raw = '';
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  let file = '';
  try {
    file = String(JSON.parse(raw).tool_input?.file_path ?? '');
  } catch {
    process.exit(0);
  }
  if (!file) process.exit(0);

  const formattable = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.json', '.css', '.html', '.yml', '.yaml'];
  if (!formattable.includes(path.extname(file).toLowerCase())) process.exit(0);

  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const resolved = path.resolve(file);
  const rel = path.relative(root, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) process.exit(0); // outside the project

  const prettier = path.join(root, 'node_modules', 'prettier', 'bin', 'prettier.cjs');
  if (!existsSync(prettier) || !existsSync(resolved)) process.exit(0);

  spawnSync(process.execPath, [prettier, '--write', '--ignore-unknown', resolved], {
    cwd: root,
    stdio: 'ignore',
    timeout: 20000,
  });
  process.exit(0);
});
