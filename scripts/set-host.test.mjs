import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyValues, buildTargets, setHost, validateHost } from './set-host.mjs';

test('validateHost accepts IPv4 and names, rejects URLs, ports and bad octets', () => {
  assert.equal(validateHost(' 100.64.0.1 '), '100.64.0.1');
  assert.equal(validateHost('pc.tailnet.ts.net'), 'pc.tailnet.ts.net');
  for (const bad of ['', 'http://1.2.3.4', '1.2.3.4:8787', '300.1.1.1', 'a b', '1.2.3.4/x']) {
    assert.throws(() => validateHost(bad), undefined, bad);
  }
});

test('applyValues replaces, appends and keeps other lines and line endings', () => {
  const out = applyValues('# note\r\nA=1\r\nKEEP=x\r\n', { A: '2', B: '3' });
  assert.equal(out, '# note\r\nA=2\r\nKEEP=x\r\nB=3\r\n');
  assert.equal(applyValues('', { A: '1' }), 'A=1\n');
});

test('setHost writes all three files, fixes a mismatch, and is idempotent', () => {
  const root = mkdtempSync(join(tmpdir(), 'hb-host-'));
  mkdirSync(join(root, 'apps/api'), { recursive: true });
  writeFileSync(join(root, 'apps/api/.env.preprod'), 'LIVEKIT_URL=ws://100.1.1.1:7880\nKEEP=1\n');

  const first = setHost(root, '100.9.9.9');
  assert.deepEqual(
    first.map((c) => c.state),
    ['created', 'updated', 'created'],
  );
  const api = readFileSync(join(root, 'apps/api/.env.preprod'), 'utf8');
  assert.match(api, /LIVEKIT_URL=ws:\/\/100\.9\.9\.9:7880/);
  assert.match(api, /KEEP=1/);
  assert.doesNotMatch(api, /100\.1\.1\.1/);
  assert.match(
    readFileSync(join(root, 'infrastructure/.env.preprod'), 'utf8'),
    /API_BIND=100\.9\.9\.9/,
  );
  assert.match(
    readFileSync(join(root, 'apps/desktop/.env.preprod'), 'utf8'),
    /MAIN_VITE_API_URL=http:\/\/100\.9\.9\.9:8787/,
  );

  assert.ok(setHost(root, '100.9.9.9').every((c) => c.state === 'unchanged'));
});

test('dry run writes nothing', () => {
  const root = mkdtempSync(join(tmpdir(), 'hb-host-'));
  setHost(root, '100.9.9.9', { dryRun: true });
  assert.equal(existsSync(join(root, 'apps/desktop/.env.preprod')), false);
  assert.equal(buildTargets('h').length, 3);
});
