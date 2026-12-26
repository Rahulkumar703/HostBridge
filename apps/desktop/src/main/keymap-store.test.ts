import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_KEYMAP } from '@hostbridge/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadKeymap, mergeKeymap, saveKeymap } from './keymap-store';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hb-keymap-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('mergeKeymap', () => {
  it('merges a partial file over the defaults', () => {
    expect(mergeKeymap({ toggleCamera: 'Alt+C' })).toEqual({
      ...DEFAULT_KEYMAP,
      toggleCamera: 'Alt+C',
    });
  });
  it('ignores invalid accelerators and wrong types', () => {
    expect(mergeKeymap({ toggleCamera: 'Meta+C', toggleLock: 5, toggleWindow: 'x' })).toEqual(
      DEFAULT_KEYMAP,
    );
  });
  it('ignores duplicates and non-objects', () => {
    expect(mergeKeymap({ toggleCamera: 'Control+D' }).toggleCamera).toBe('Control+E');
    expect(mergeKeymap(null)).toEqual(DEFAULT_KEYMAP);
    expect(mergeKeymap([1])).toEqual(DEFAULT_KEYMAP);
  });
});

describe('load and save', () => {
  it('returns defaults for a missing or corrupt file', async () => {
    const file = join(dir, 'keymap.json');
    expect(await loadKeymap(file)).toEqual(DEFAULT_KEYMAP);
    await writeFile(file, '{not json');
    expect(await loadKeymap(file)).toEqual(DEFAULT_KEYMAP);
  });
  it('round-trips', async () => {
    const file = join(dir, 'sub', 'keymap.json');
    const map = { ...DEFAULT_KEYMAP, toggleLock: 'Alt+Shift+L' };
    await saveKeymap(file, map);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(map);
    expect(await loadKeymap(file)).toEqual(map);
  });
});

describe('keys of removed actions', () => {
  it('ignores them in a saved map and keeps every other saved key', () => {
    const merged = mergeKeymap({
      answerLatest: 'Control+Shift+A',
      previousQuestion: 'Control+Shift+Up',
      nextQuestion: 'Control+Shift+Down',
      toggleLock: 'Alt+Shift+L',
      // A key that a removed action used to hold is free again.
      toggleSubtitles: 'Control+Shift+A',
    });
    expect(merged).toEqual({
      ...DEFAULT_KEYMAP,
      toggleLock: 'Alt+Shift+L',
      toggleSubtitles: 'Control+Shift+A',
    });
  });
});
