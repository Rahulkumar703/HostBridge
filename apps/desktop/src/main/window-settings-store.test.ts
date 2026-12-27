import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BROWSER_PREFS,
  DEFAULT_KEY_ENABLED,
  DEFAULT_SUBTITLE_PREFS,
} from '@hostbridge/shared';
import {
  createWindowSettingsSink,
  loadAlwaysOnTop,
  loadBrowserPrefs,
  loadCaptureHidden,
  loadFloatPrefs,
  loadKeyEnabled,
  saveCaptureHidden,
  saveKeyEnabled,
  loadOpacity,
  loadSubtitleModel,
  loadSubtitlePrefs,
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

  it('keeps the separate-window settings when an older version saved one more', async () => {
    await writeFile(
      file,
      '{"floatPrefs":{"browser":true,"browserOpacity":0.85,"browserInShare":true}}',
      'utf8',
    );
    expect(await loadFloatPrefs(file)).toEqual({
      browser: true,
      captions: false,
      plainPanels: true,
    });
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
});

describe('browser mode settings', () => {
  it('defaults to not keeping the website loaded, also for an invalid value', async () => {
    expect(await loadBrowserPrefs(file)).toEqual(DEFAULT_BROWSER_PREFS);
    await writeFile(file, '{"browserPrefs":{"keepLoaded":"yes"}}', 'utf8');
    expect(await loadBrowserPrefs(file)).toEqual(DEFAULT_BROWSER_PREFS);
  });

  it('turns a saved paste mode off unless the notice was accepted', async () => {
    await writeFile(file, '{"browserPrefs":{"pasteMode":"send"}}', 'utf8');
    expect((await loadBrowserPrefs(file)).pasteMode).toBe('off');
    const saved = '{"browserPrefs":{"pasteMode":"send","pasteNoticeAccepted":true}}';
    await writeFile(file, saved, 'utf8');
    expect((await loadBrowserPrefs(file)).pasteMode).toBe('send');
  });

  it('loads the removed paste-only mode as off and keeps the other settings', async () => {
    const saved = {
      keepLoaded: true,
      pasteMode: 'paste',
      pasteMyVoice: true,
      pasteNoticeAccepted: true,
    };
    await writeFile(file, JSON.stringify({ browserPrefs: saved }), 'utf8');
    // `pasteMyVoice` was removed too: it is dropped, and nothing else is lost.
    expect(await loadBrowserPrefs(file)).toEqual({
      keepLoaded: true,
      pasteMode: 'off',
      pasteNoticeAccepted: true,
    });
  });

  it('loses nothing when several settings are saved at the same moment', async () => {
    await Promise.all([
      saveOpacity(file, 0.7),
      saveAlwaysOnTop(file, true),
      saveCaptureHidden(file, false),
      saveKeyEnabled(file, DEFAULT_KEY_ENABLED),
    ]);
    expect(await loadOpacity(file)).toBe(0.7);
    expect(await loadAlwaysOnTop(file)).toBe(true);
    expect(await loadCaptureHidden(file)).toBe(false);
  });

  it('saves through the sink and keeps the other settings', async () => {
    await saveOpacity(file, 0.6);
    createWindowSettingsSink(file).saveBrowserPrefs({ ...DEFAULT_BROWSER_PREFS, keepLoaded: true });
    await vi.waitFor(async () =>
      expect(await loadBrowserPrefs(file)).toEqual({ ...DEFAULT_BROWSER_PREFS, keepLoaded: true }),
    );
    expect(await loadOpacity(file)).toBe(0.6);
  });
});

describe('files written by older versions', () => {
  it('keeps every other key switch when removed actions are saved', async () => {
    const keyEnabled = {
      answerLatest: false,
      previousQuestion: false,
      nextQuestion: true,
      toggleLock: false,
      toggleCaptureVisibility: true,
    };
    await writeFile(file, JSON.stringify({ keyEnabled }), 'utf8');
    const loaded = await loadKeyEnabled(file);
    expect(loaded).toEqual({
      ...DEFAULT_KEY_ENABLED,
      toggleLock: false,
      toggleCaptureVisibility: true,
    });
    // The loaded map can be saved again: nothing of the removed actions is left in it.
    await saveKeyEnabled(file, loaded);
    expect(await loadKeyEnabled(file)).toEqual(loaded);
  });

  it('loads subtitle preferences that still hold view and scrollToLatest', async () => {
    const subtitlePrefs = {
      view: 'list',
      scrollToLatest: true,
      autoCopyLines: true,
      subtitleMyVoice: true,
      captionPosition: 0.25,
    };
    await writeFile(file, JSON.stringify({ subtitlePrefs }), 'utf8');
    expect(await loadSubtitlePrefs(file)).toEqual({
      ...DEFAULT_SUBTITLE_PREFS,
      autoCopyLines: true,
      subtitleMyVoice: true,
      captionPosition: 0.25,
    });
  });
});
