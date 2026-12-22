/** Maps a Markdown fence tag to a supported language id, or null for plain text. */
const ALIASES: Record<string, string> = {
  java: 'java',
  js: 'javascript',
  javascript: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  node: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  typescript: 'typescript',
  tsx: 'tsx',
  sql: 'sql',
  json: 'json',
  jsonc: 'json',
  bash: 'bash',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  console: 'bash',
  python: 'python',
  py: 'python',
  html: 'markup',
  xml: 'markup',
  svg: 'markup',
  markup: 'markup',
  css: 'css',
  yaml: 'yaml',
  yml: 'yaml',
};

/** Short label for the chip above the block. */
const LABELS: Record<string, string> = {
  javascript: 'js',
  typescript: 'ts',
  markup: 'html',
  bash: 'bash',
  python: 'python',
};

export function resolveLanguage(tag: string): string | null {
  return ALIASES[tag.trim().toLowerCase()] ?? null;
}

/** The chip text: the known short name, else the tag as written, else "text". */
export function languageLabel(tag: string): string {
  const id = resolveLanguage(tag);
  if (id) return LABELS[id] ?? id;
  const raw = tag.trim().toLowerCase();
  return raw === '' ? 'text' : raw.slice(0, 16);
}
