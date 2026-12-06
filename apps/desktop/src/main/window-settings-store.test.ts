import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_KEY_ENABLED } from '@hostbridge/shared';
import {
  createWindowSettingsSink,
  loadAlwaysOnTop,
  loadCaptureHidden,
  loadKeyEnabled,
  saveCaptureHidden,
  saveKeyEnabled,
  loadOpacity,
  loadSubtitleModel,
  loadSubtitleTerms,
  saveSubtitleTerms,
  saveAlwaysOnTop,
  saveOpacity,
  saveSubtitleModel,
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

  it('persists the subtitle model, defaults to Parakeet 110M, ignores bad values', async () => {
    expect(await loadSubtitleModel(file)).toBe('parakeet-110m');
    await saveOpacity(file, 0.5);
    await saveSubtitleModel(file, 'parakeet-110m');
    expect(await loadSubtitleModel(file)).toBe('parakeet-110m');
    await writeFile(file, '{"subtitleModel":"parakeet-0.6b"}', 'utf8'); // removed model
    expect(await loadSubtitleModel(file)).toBe('parakeet-110m');
    await saveOpacity(file, 0.5);
    expect(await loadOpacity(file)).toBe(0.5);
    await writeFile(file, '{"subtitleModel":"../evil"}', 'utf8');
    expect(await loadSubtitleModel(file)).toBe('parakeet-110m');
    await expect(saveSubtitleModel(file, 'x' as never)).rejects.toThrow();
  });

  it('migrates a stored zipformer-en selection to parakeet-110m', async () => {
    await writeFile(file, '{"subtitleModel":"zipformer-en"}', 'utf8');
    expect(await loadSubtitleModel(file)).toBe('parakeet-110m');
  });

  it('migrates older settings without keyEnabled: all on, capture key off', async () => {
    await writeFile(file, '{"opacity":0.8,"alwaysOnTop":true}', 'utf8');
    expect(await loadKeyEnabled(file)).toEqual(DEFAULT_KEY_ENABLED);
    const loaded = await loadKeyEnabled(file);
    expect(loaded.toggleWindow).toBe(true);
    expect(loaded.toggleClickThrough).toBe(true);
    expect(loaded.toggleCaptureVisibility).toBe(false);
  });

  it('keeps valid keyEnabled entries and defaults the missing or invalid ones', async () => {
    await writeFile(
      file,
      '{"keyEnabled":{"nudgeLeft":false,"toggleCaptureVisibility":true,"opacityUp":"no","bogus":false}}',
      'utf8',
    );
    const loaded = await loadKeyEnabled(file);
    expect(loaded.nudgeLeft).toBe(false);
    expect(loaded.toggleCaptureVisibility).toBe(true);
    expect(loaded.opacityUp).toBe(true);
    expect(loaded).not.toHaveProperty('bogus');
    for (const content of ['not json', '{"keyEnabled":[1]}', '{"keyEnabled":null}']) {
      await writeFile(file, content, 'utf8');
      expect(await loadKeyEnabled(file), content).toEqual(DEFAULT_KEY_ENABLED);
    }
  });

  it('saves keyEnabled and the capture choice without losing other settings', async () => {
    await saveOpacity(file, 0.6);
    await saveKeyEnabled(file, { ...DEFAULT_KEY_ENABLED, toggleCaptureVisibility: true });
    await saveCaptureHidden(file, false);
    expect((await loadKeyEnabled(file)).toggleCaptureVisibility).toBe(true);
    expect(await loadCaptureHidden(file)).toBe(false);
    expect(await loadOpacity(file)).toBe(0.6);
  });

  it('keeps the D-04 default (hidden from capture) when nothing valid is saved', async () => {
    expect(await loadCaptureHidden(file)).toBe(true);
    await writeFile(file, '{"captureHidden":"no"}', 'utf8');
    expect(await loadCaptureHidden(file)).toBe(true);
  });

  it('persists subtitle terms, defaults to an empty list, rejects invalid data', async () => {
    expect(await loadSubtitleTerms(file)).toEqual([]);
    await saveSubtitleTerms(file, ['Kafka', 'Vite']);
    expect(await loadSubtitleTerms(file)).toEqual(['Kafka', 'Vite']);
    await expect(saveSubtitleTerms(file, Array(201).fill('a'))).rejects.toThrow();
    await expect(saveSubtitleTerms(file, ['x'.repeat(61)])).rejects.toThrow();
    await writeFile(file, '{"subtitleUserTerms":"nope"}', 'utf8');
    expect(await loadSubtitleTerms(file)).toEqual([]);
  });
});
