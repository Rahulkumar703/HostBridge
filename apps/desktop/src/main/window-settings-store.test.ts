import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createWindowSettingsSink,
  loadAlwaysOnTop,
  loadOpacity,
  saveAlwaysOnTop,
  saveOpacity,
} from './window-settings-store';

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hb-ws-'));
  file = join(dir, 'window-settings.json');
});
afterEach(async () => {
  vi.useRealTimers();
  await rm(dir, { recursive: true, force: true });
});

describe('window settings store', () => {
  it('is solid when there is no file', async () => {
    expect(await loadOpacity(file)).toBe(1);
  });

  it('saves and loads the opacity', async () => {
    await saveOpacity(file, 0.6);
    expect(await loadOpacity(file)).toBe(0.6);
  });

  it.each([`{"opacity":0.05}`, `{"opacity":"0.5"}`, `{"opacity":2}`, 'not json', '{}'])(
    'ignores an invalid file (%s): never invisible',
    async (content) => {
      await writeFile(file, content, 'utf8');
      expect(await loadOpacity(file)).toBe(1);
    },
  );

  it('writes only the last value of a quick series', async () => {
    vi.useFakeTimers();
    const sink = createWindowSettingsSink(file, 400);
    sink.saveOpacity(0.9);
    sink.saveOpacity(0.7);
    sink.saveOpacity(0.5);
    await vi.advanceTimersByTimeAsync(500);
    vi.useRealTimers();
    await vi.waitFor(async () => expect(await loadOpacity(file)).toBe(0.5)); // the write is real I/O
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ opacity: 0.5 });
  });

  it('is always on top by default, and when the file is missing or invalid', async () => {
    expect(await loadAlwaysOnTop(file)).toBe(true);
    for (const content of ['not json', '{}', '{"alwaysOnTop":"no"}', '[]', 'null']) {
      await writeFile(file, content, 'utf8');
      expect(await loadAlwaysOnTop(file), content).toBe(true);
    }
  });

  it('saves and loads always on top without losing the opacity', async () => {
    await saveOpacity(file, 0.6);
    await saveAlwaysOnTop(file, false);
    expect(await loadAlwaysOnTop(file)).toBe(false);
    expect(await loadOpacity(file)).toBe(0.6);
    await saveOpacity(file, 0.8);
    expect(await loadAlwaysOnTop(file)).toBe(false);
  });
});
