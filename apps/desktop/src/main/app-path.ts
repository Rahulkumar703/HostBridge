import { normalize, resolve, sep } from 'node:path';

/**
 * Maps a URL path of the app scheme (for example `/assets/index.js`) to a file inside `root`.
 * Returns null for anything that would leave `root` (path traversal) or is malformed.
 */
export function resolveAppPath(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^[/\\]+/, '');
  const resolvedRoot = resolve(root);
  const target = resolve(resolvedRoot, normalize(relative));
  if (target !== resolvedRoot && !target.startsWith(resolvedRoot + sep)) return null;
  return target;
}
