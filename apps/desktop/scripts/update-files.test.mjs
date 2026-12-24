import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { installerName, rewriteChannelFile, sha512Of } from './update-files.mjs';

const YML = [
  'version: 1.7.2',
  'files:',
  '  - url: HostBridge-Setup-1.7.2.exe',
  '    sha512: OLD==',
  '    size: 100',
  'path: HostBridge-Setup-1.7.2.exe',
  'sha512: OLD==',
  "releaseDate: '2026-12-24T09:33:16.819Z'",
  '',
].join('\n');

const signed = { url: 'HostBridge-Setup-1.7.2.exe', sha512: 'NEW==', size: 123 };

test('installerName reads the path line', () => {
  assert.equal(installerName(YML), 'HostBridge-Setup-1.7.2.exe');
  assert.throws(() => installerName('version: 1\n'));
});

test('rewriteChannelFile sets the signed hash and size, and keeps everything else', () => {
  const out = rewriteChannelFile(YML, signed);
  assert.equal(
    out,
    YML.replace('    sha512: OLD==', '    sha512: NEW==')
      .replace('    size: 100', '    size: 123')
      .replace('\nsha512: OLD==', '\nsha512: NEW=='),
  );
});

test('rewriteChannelFile keeps Windows line endings', () => {
  const out = rewriteChannelFile(YML.replace(/\n/g, '\r\n'), signed);
  assert.ok(out.includes('    size: 123\r\n'));
  assert.ok(!/[^\r]\n/.test(out));
});

test('rewriteChannelFile refuses a file the channel file does not list', () => {
  assert.throws(() => rewriteChannelFile(YML, { ...signed, url: 'Other.exe' }), /Other\.exe/);
});

test('rewriteChannelFile leaves other files in the list alone', () => {
  const two = YML.replace('path:', '  - url: Other.exe\n    sha512: KEEP==\n    size: 7\npath:');
  const out = rewriteChannelFile(two, signed);
  assert.ok(out.includes('  - url: Other.exe\n    sha512: KEEP==\n    size: 7\n'));
});

test('sha512Of gives the base64 SHA-512 electron-updater checks', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'hb-update-files-')), 'a.bin');
  writeFileSync(file, 'abc');
  assert.equal(
    await sha512Of(file),
    '3a81oZNherrMQXNJriBBMRLm+k6JqX6iCp7u5ktV05ohkpkqJ0/BqDa6PCOj/uu9RU1EI2Q86A4qmslPpUyknw==',
  );
});
