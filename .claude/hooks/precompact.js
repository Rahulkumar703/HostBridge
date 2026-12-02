// PreCompact hook: its stdout becomes instructions for the compaction summary, so the facts that
// must survive are named here, with live repository state added.
const { spawnSync } = require('node:child_process');

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const git = (args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '(unavailable)';
};

const lines = [
  'HostBridge compaction: preserve these in the summary.',
  '- Current phase or task, what is done, what is in progress, and the exact next step.',
  '- Every product decision the user made (D-xx in docs/product/OPEN_QUESTIONS.md) and any approval or refusal they gave in this session.',
  '- Files created or changed, commands run and their real results (pass/fail counts), and anything not yet verified.',
  '- Open questions waiting on the user, and anything the user asked to be done later.',
  '- Do not keep file contents; docs/PROJECT_STATUS.md, CLAUDE.md and the docs hold the details. After compaction, read docs/PROJECT_STATUS.md first.',
  '',
  'Repository state: last commit: ' + git(['log', '-1', '--oneline']),
  'Uncommitted files: ' + (git(['status', '--short']).split('\n').filter(Boolean).length || 0),
];
console.log(lines.join('\n'));
process.exit(0);
