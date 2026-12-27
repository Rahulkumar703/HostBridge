import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  DEFAULT_KEY_ENABLED,
  DEFAULT_SETTINGS,
  DEFAULT_SUBTITLE_MODEL,
  KEYMAP_ACTIONS,
  keyEnabledSchema,
  opacityPayloadSchema,
  subtitleEngineSchema,
  subtitlePrefsSchema,
  DEFAULT_SUBTITLE_PREFS,
  browserPrefsSchema,
  DEFAULT_BROWSER_PREFS,
  type BrowserPrefs,
  type SubtitlePrefs,
  DEFAULT_SUBTITLE_ENGINE,
  subtitleModelIdSchema,
  type KeyEnabled,
  type SubtitleEngine,
  type SubtitleModelId,
} from '@hostbridge/shared';

import {
  DEFAULT_FLOAT_PREFS,
  floatPrefsSchema,
  floatPlacesSchema,
  type FloatPlaces,
  type FloatPrefs,
} from '@hostbridge/shared';
import { parseAlertPrefs, type AlertPrefs } from './alert-prefs';

/** What the IPC layer needs from the window settings file. */
export interface WindowSettingsSink {
  /** Remembers the opacity. Many calls in a row (a slider drag) become one write. */
  saveOpacity(opacity: number): void;
  /** Remembers the always-on-top choice (written at once; it changes rarely). */
  saveAlwaysOnTop(on: boolean): void;
  /** Remembers whether the window is hidden from screen capture. */
  saveCaptureHidden(hidden: boolean): void;
  /** Remembers the call alert switches (all off by default, ADR-0029). */
  saveAlertPrefs(prefs: AlertPrefs): void;
  /** Remembers the browser mode settings (ADR-0033). */
  saveBrowserPrefs(prefs: BrowserPrefs): void;
  /** Remembers the detached windows: the settings, and where they were (ADR-0039). */
  saveFloatPrefs(prefs: FloatPrefs): void;
  saveFloatPlaces(places: FloatPlaces): void;
}

async function readAll(file: string): Promise<Record<string, unknown>> {
  try {
    const data: unknown = JSON.parse(await readFile(file, 'utf8'));
    return typeof data === 'object' && data !== null && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** The saved opacity, or 1 (solid) if there is none or it is not valid. Never throws. */
export async function loadOpacity(file: string): Promise<number> {
  const parsed = opacityPayloadSchema.safeParse((await readAll(file))['opacity']);
  return parsed.success ? parsed.data : 1;
}

/** The saved always-on-top choice; true (the default) if there is none or it is not valid. */
export async function loadAlwaysOnTop(file: string): Promise<boolean> {
  const value = (await readAll(file))['alwaysOnTop'];
  return typeof value === 'boolean' ? value : true;
}

/**
 * The saved subtitle model choice; the default if there is none or it is not valid. The removed
 * streaming model ('zipformer-en') becomes the default.
 */
export async function loadSubtitleModel(file: string): Promise<SubtitleModelId> {
  const parsed = subtitleModelIdSchema.safeParse((await readAll(file))['subtitleModel']);
  return parsed.success ? parsed.data : DEFAULT_SUBTITLE_MODEL;
}

/** The saved subtitle engine; 'local' (no audio leaves the PC) unless the user chose cloud. */
export async function loadSubtitleEngine(file: string): Promise<SubtitleEngine> {
  const parsed = subtitleEngineSchema.safeParse((await readAll(file))['subtitleEngine']);
  return parsed.success ? parsed.data : DEFAULT_SUBTITLE_ENGINE;
}

export async function saveSubtitleEngine(file: string, engine: SubtitleEngine): Promise<void> {
  await saveKey(file, 'subtitleEngine', subtitleEngineSchema.parse(engine));
}

/** Subtitle preferences (auto copy, history); the defaults if none are saved. Never throws. */
export async function loadSubtitlePrefs(file: string): Promise<SubtitlePrefs> {
  const parsed = subtitlePrefsSchema.safeParse((await readAll(file))['subtitlePrefs'] ?? {});
  return parsed.success ? parsed.data : { ...DEFAULT_SUBTITLE_PREFS };
}

export async function saveSubtitlePrefs(file: string, prefs: SubtitlePrefs): Promise<void> {
  await saveKey(file, 'subtitlePrefs', subtitlePrefsSchema.parse(prefs));
}

/**
 * Which key mappings are switched on. Missing file, missing entries (older settings) or non-boolean
 * values fall back to DEFAULT_KEY_ENABLED. Never throws.
 */
export async function loadKeyEnabled(file: string): Promise<KeyEnabled> {
  const raw = (await readAll(file))['keyEnabled'];
  const merged: KeyEnabled = { ...DEFAULT_KEY_ENABLED };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return merged;
  const data = raw as Record<string, unknown>;
  for (const action of KEYMAP_ACTIONS) {
    if (typeof data[action] === 'boolean') merged[action] = data[action];
  }
  return merged;
}

export const saveKeyEnabled = (file: string, enabled: KeyEnabled): Promise<void> =>
  saveKey(file, 'keyEnabled', keyEnabledSchema.parse(enabled));

/** Whether the window is hidden from screen capture; D-04 default (on) if none or not valid. */
export async function loadCaptureHidden(file: string): Promise<boolean> {
  const value = (await readAll(file))['captureHidden'];
  return typeof value === 'boolean' ? value : DEFAULT_SETTINGS.contentProtection;
}

export const saveCaptureHidden = (file: string, hidden: boolean): Promise<void> =>
  saveKey(file, 'captureHidden', hidden);

/** Call alert switches (ADR-0029); every missing or invalid value is off. Never throws. */
export async function loadAlertPrefs(file: string): Promise<AlertPrefs> {
  return parseAlertPrefs((await readAll(file))['alertPrefs']);
}

export const saveAlertPrefs = (file: string, prefs: AlertPrefs): Promise<void> =>
  saveKey(file, 'alertPrefs', parseAlertPrefs(prefs));

/** Browser mode settings; the defaults if missing or not valid. Never throws. */
export async function loadBrowserPrefs(file: string): Promise<BrowserPrefs> {
  const saved = (await readAll(file))['browserPrefs'];
  // Settings added later are missing in an older file: they get their defaults.
  const merged: Record<string, unknown> = {
    ...DEFAULT_BROWSER_PREFS,
    ...(typeof saved === 'object' ? saved : {}),
  };
  // "Paste only" was removed: it becomes off, and the other settings stay.
  if (merged['pasteMode'] === 'paste') merged['pasteMode'] = 'off';
  delete merged['pasteMyVoice']; // removed: all captions are sent
  const parsed = browserPrefsSchema.safeParse(merged);
  if (!parsed.success) return { ...DEFAULT_BROWSER_PREFS };
  const prefs = parsed.data;
  // No pasting without the accepted notice, whatever the file says.
  return prefs.pasteNoticeAccepted ? prefs : { ...prefs, pasteMode: 'off' };
}

export const saveBrowserPrefs = (file: string, prefs: BrowserPrefs): Promise<void> =>
  saveKey(file, 'browserPrefs', browserPrefsSchema.parse(prefs));

/** Detached windows; the defaults (all off, hidden from capture) if missing or not valid. */
export async function loadFloatPrefs(file: string): Promise<FloatPrefs> {
  const saved = (await readAll(file))['floatPrefs'];
  // A setting of an earlier version is dropped, not a reason to forget the others.
  const parsed = floatPrefsSchema.strip().safeParse({
    ...DEFAULT_FLOAT_PREFS,
    ...(typeof saved === 'object' ? saved : {}),
  });
  return parsed.success ? parsed.data : { ...DEFAULT_FLOAT_PREFS };
}

/** Where the detached windows were last; null for the first place. Never throws. */
export async function loadFloatPlaces(file: string): Promise<FloatPlaces> {
  const parsed = floatPlacesSchema.safeParse((await readAll(file))['floatPlaces']);
  return parsed.success ? parsed.data : { browser: null, captions: null };
}

/** Writes to one file run one after another, whoever asks, so none loses another's key. */
const writes = new Map<string, Promise<void>>();
function saveKey(file: string, key: string, value: unknown): Promise<void> {
  const job = (writes.get(file) ?? Promise.resolve()).then(() => writeKey(file, key, value));
  writes.set(
    file,
    job.catch(() => undefined),
  );
  return job;
}

/** Changes one key, keeping the others. Writes to a temporary file, then renames it over the real one. */
async function writeKey(file: string, key: string, value: unknown): Promise<void> {
  const current = await readAll(file);
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify({ ...current, [key]: value }), 'utf8');
  await rename(temp, file);
}

export const saveOpacity = (file: string, opacity: number): Promise<void> =>
  saveKey(file, 'opacity', opacity);
export const saveAlwaysOnTop = (file: string, on: boolean): Promise<void> =>
  saveKey(file, 'alwaysOnTop', on);

export async function saveSubtitleModel(file: string, id: SubtitleModelId): Promise<void> {
  await saveKey(file, 'subtitleModel', subtitleModelIdSchema.parse(id));
}

/** Debounced writer for the opacity; all writes run one after another so none loses another's key. */
export function createWindowSettingsSink(file: string, delayMs = 400): WindowSettingsSink {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();
  const queue = (job: () => Promise<void>): void => {
    chain = chain.then(job).catch(() => undefined); // best effort; the defaults apply next launch
  };
  return {
    saveOpacity(opacity) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        queue(() => saveOpacity(file, opacity));
      }, delayMs);
    },
    saveAlwaysOnTop(on) {
      queue(() => saveAlwaysOnTop(file, on));
    },
    saveCaptureHidden(hidden) {
      queue(() => saveCaptureHidden(file, hidden));
    },
    saveAlertPrefs(prefs) {
      queue(() => saveAlertPrefs(file, prefs));
    },
    saveBrowserPrefs(prefs) {
      queue(() => saveBrowserPrefs(file, prefs));
    },
    saveFloatPrefs(prefs) {
      queue(() => saveKey(file, 'floatPrefs', floatPrefsSchema.parse(prefs)));
    },
    saveFloatPlaces(places) {
      queue(() => saveKey(file, 'floatPlaces', places));
    },
  };
}
