import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveAppPath } from './app-path';

const root = resolve('C:/app/out/renderer');

describe('resolveAppPath', () => {
  it('serves index.html for the root path', () => {
    expect(resolveAppPath(root, '/')).toBe(join(root, 'index.html'));
  });

  it('maps normal asset paths inside the root', () => {
    expect(resolveAppPath(root, '/assets/index.js')).toBe(join(root, 'assets', 'index.js'));
  });

  it.each([
    '/../secret.txt',
    '/assets/../../secret.txt',
    '/%2e%2e/secret.txt',
    '/..%5Csecret.txt',
    '/%2E%2E%2F%2E%2E%2Fsecret.txt',
    '/C:/Windows/win.ini',
    '/bad%00.txt',
    '/%E0%A4%A',
  ])('rejects %s', (path) => {
    expect(resolveAppPath(root, path)).toBeNull();
  });

  it('treats leading slashes as relative, so a UNC-looking path stays inside the root', () => {
    const result = resolveAppPath(root, '/\\\\server\\share\\x');
    expect(result).not.toBeNull();
    expect(result?.startsWith(root)).toBe(true);
  });
});
