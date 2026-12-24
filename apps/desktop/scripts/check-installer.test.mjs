import assert from 'node:assert/strict';
import { test } from 'node:test';
import { updateConfigProblems } from './check-installer.mjs';

const GOOD = [
  'owner: Rahulkumar703',
  'repo: HostBridge',
  'provider: github',
  'releaseType: release',
  'channel: preprod',
  'updaterCacheDirName: hostbridge-updater',
  'publisherName:',
  '  - SignPath Foundation',
  '',
].join('\n');
const want = { channel: 'preprod', publisher: 'SignPath Foundation' };

test('a signed preprod build passes', () => {
  assert.deepEqual(updateConfigProblems(GOOD, want), []);
  assert.deepEqual(updateConfigProblems(GOOD.replace(/\n/g, '\r\n'), want), []);
});

test('no publisher name (the unsigned builds before ADR-0032) fails', () => {
  const unsigned = GOOD.replace('publisherName:\n  - SignPath Foundation\n', '');
  assert.deepEqual(updateConfigProblems(unsigned, want), [
    'publisherName does not list SignPath Foundation',
  ]);
});

test('the wrong channel or publisher fails', () => {
  assert.deepEqual(updateConfigProblems(GOOD, { ...want, channel: 'latest' }), [
    'channel is not latest',
  ]);
  assert.deepEqual(updateConfigProblems(GOOD.replace('SignPath Foundation', 'Someone'), want), [
    'publisherName does not list SignPath Foundation',
  ]);
});
