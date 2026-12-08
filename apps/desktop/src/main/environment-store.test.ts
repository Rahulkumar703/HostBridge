import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  loadCustomAddress,
  loadCustomAddressSync,
  loadEnvironmentSelection,
  loadEnvironmentSelectionSync,
  saveCustomAddress,
  saveEnvironmentSelection,
} from './environment-store';
import { loadRuntimeConfig } from './config';
import { buildEnvironmentList } from './environments';

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hb-env-'));
  file = join(dir, 'environment-selection.json');
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('environment store', () => {
  it('gives nothing for a missing or damaged file', async () => {
    await expect(loadEnvironmentSelection(file)).resolves.toEqual({});
    await writeFile(file, '{oops', 'utf8');
    await expect(loadEnvironmentSelection(file)).resolves.toEqual({});
    expect(loadEnvironmentSelectionSync(file)).toEqual({});
  });

  it('rejects an unknown id, a URL or a wrong type, keeping a valid one', async () => {
    await writeFile(file, JSON.stringify({ apiId: 'https://evil.example', livekitId: 'prod' }));
    expect(loadEnvironmentSelectionSync(file)).toEqual({ livekitId: 'prod' });
    await writeFile(file, JSON.stringify({ apiId: 5, livekitId: ['dev'] }));
    await expect(loadEnvironmentSelection(file)).resolves.toEqual({});
  });

  it('persists a choice atomically and config applies it', async () => {
    await saveEnvironmentSelection(file, { apiId: 'prod', livekitId: 'dev' });
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ apiId: 'prod', livekitId: 'dev' });
    const list = buildEnvironmentList(
      { prod: { api: 'https://api.example.com', livekit: 'wss://l.example.com' } },
      'dev',
    );
    const config = loadRuntimeConfig(
      { MODE: 'dev' },
      { environments: list, saved: loadEnvironmentSelectionSync(file) },
    );
    expect(config.selection).toEqual({ apiId: 'prod', livekitId: 'dev' });
    expect(config.apiUrl).toBe('https://api.example.com');
  });

  it('refuses to save an unknown id', async () => {
    await expect(
      saveEnvironmentSelection(file, { apiId: 'x', livekitId: 'dev' } as never),
    ).rejects.toThrow();
  });

  it('stores the typed address next to the choice, each save keeping the other', async () => {
    await saveEnvironmentSelection(file, { apiId: 'dev', livekitId: 'preprod' });
    await saveCustomAddress(file, '100.64.0.5:8787');
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      apiId: 'dev',
      livekitId: 'preprod',
      customAddress: '100.64.0.5:8787',
    });
    await saveEnvironmentSelection(file, { apiId: 'preprod', livekitId: 'preprod' });
    await expect(loadCustomAddress(file)).resolves.toBe('100.64.0.5:8787');
    expect(loadCustomAddressSync(file)).toBe('100.64.0.5:8787');
    await expect(loadEnvironmentSelection(file)).resolves.toEqual({
      apiId: 'preprod',
      livekitId: 'preprod',
    });
  });

  it('removes the address with null and keeps the choice', async () => {
    await saveEnvironmentSelection(file, { apiId: 'dev', livekitId: 'dev' });
    await saveCustomAddress(file, 'host-name');
    await saveCustomAddress(file, null);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ apiId: 'dev', livekitId: 'dev' });
    await expect(loadCustomAddress(file)).resolves.toBeNull();
  });

  it('recovers from a damaged file when saving an address', async () => {
    await writeFile(file, '{oops', 'utf8');
    await saveCustomAddress(file, '100.64.0.5');
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ customAddress: '100.64.0.5' });
  });

  it('drops an invalid saved address on load and refuses to save one', async () => {
    for (const bad of ['http://evil.example', 'a b', 5, null]) {
      await writeFile(file, JSON.stringify({ customAddress: bad }));
      await expect(loadCustomAddress(file)).resolves.toBeNull();
      expect(loadCustomAddressSync(file)).toBeNull();
    }
    await expect(saveCustomAddress(file, 'http://evil.example')).rejects.toThrow();
    await rm(file, { force: true });
    await expect(loadCustomAddress(file)).resolves.toBeNull();
  });
});
