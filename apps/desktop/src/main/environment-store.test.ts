import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  loadEnvironmentStore,
  loadEnvironmentStoreSync,
  saveEnvironmentStore,
  withServer,
} from './environment-store';
import { MAX_SERVERS, serverIdFor } from './environments';

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hb-env-'));
  file = join(dir, 'environment-selection.json');
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const entry = (address: string) => ({ id: serverIdFor(address), address });
const none = { servers: [], selectedId: 'builtin' };

describe('environment store', () => {
  it('gives the built-in default for a missing or damaged file', async () => {
    await expect(loadEnvironmentStore(file)).resolves.toEqual(none);
    await writeFile(file, '{oops', 'utf8');
    await expect(loadEnvironmentStore(file)).resolves.toEqual(none);
    expect(loadEnvironmentStoreSync(file)).toEqual(none);
  });

  it('persists servers and the selection, and reads them back', async () => {
    const store = {
      servers: [entry('100.64.0.5'), entry('host-b:9000')],
      selectedId: entry('host-b:9000').id,
    };
    await saveEnvironmentStore(file, store);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(store);
    await expect(loadEnvironmentStore(file)).resolves.toEqual(store);
    expect(loadEnvironmentStoreSync(file)).toEqual(store);
  });

  it('drops invalid addresses, duplicates and an unknown selected id', async () => {
    await writeFile(
      file,
      JSON.stringify({
        servers: [
          { address: 'http://evil.example' },
          { address: '100.64.0.5' },
          { address: '100.64.0.5' },
          { address: 'HOST-A' },
          { address: 'host-a' },
          5,
          null,
        ],
        selectedId: 'srv-doesnotexist',
      }),
    );
    expect(loadEnvironmentStoreSync(file)).toEqual({
      servers: [entry('100.64.0.5'), entry('HOST-A')],
      selectedId: 'builtin',
    });
  });

  it('limits the list to the maximum', () => {
    let servers: ReturnType<typeof withServer> = [];
    for (let i = 1; i <= MAX_SERVERS + 3; i += 1) servers = withServer(servers, `10.0.0.${i}`);
    expect(servers).toHaveLength(MAX_SERVERS);
    expect(withServer(servers, '10.0.0.1')).toHaveLength(MAX_SERVERS);
  });

  it('withServer dedupes case-insensitively and rejects a bad address', () => {
    const one = withServer([], 'Host-A');
    expect(withServer(one, 'host-a')).toEqual(one);
    expect(withServer(one, 'http://x')).toEqual(one);
    expect(withServer(one, 5)).toEqual(one);
  });

  it('migrates an old own address: it becomes a saved server and is selected', async () => {
    await writeFile(
      file,
      JSON.stringify({ apiId: 'prod', livekitId: 'dev', customAddress: '100.64.0.5:8787' }),
    );
    const expected = {
      servers: [entry('100.64.0.5:8787')],
      selectedId: entry('100.64.0.5:8787').id,
    };
    expect(loadEnvironmentStoreSync(file)).toEqual(expected);
    await expect(loadEnvironmentStore(file)).resolves.toEqual(expected);
  });

  it('migrates old environment ids to the built-in server', async () => {
    await writeFile(file, JSON.stringify({ apiId: 'prod', livekitId: 'dev' }));
    expect(loadEnvironmentStoreSync(file)).toEqual(none);
  });

  it('writes the new shape only: old fields are removed on the next save', async () => {
    await writeFile(
      file,
      JSON.stringify({ apiId: 'dev', livekitId: 'dev', customAddress: 'host-a' }),
    );
    await saveEnvironmentStore(file, await loadEnvironmentStore(file));
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      servers: [entry('host-a')],
      selectedId: entry('host-a').id,
    });
  });

  it('a saved selection wins over the old own address', async () => {
    await writeFile(
      file,
      JSON.stringify({ customAddress: 'host-a', servers: [], selectedId: 'builtin' }),
    );
    expect(loadEnvironmentStoreSync(file)).toEqual({
      servers: [entry('host-a')],
      selectedId: 'builtin',
    });
  });

  it('recovers from a damaged file when saving', async () => {
    await writeFile(file, '{oops', 'utf8');
    await saveEnvironmentStore(file, { servers: [entry('100.64.0.5')], selectedId: 'builtin' });
    expect(loadEnvironmentStoreSync(file).servers).toEqual([entry('100.64.0.5')]);
  });
});
