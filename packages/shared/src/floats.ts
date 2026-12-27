import { z } from 'zod';
import { captionRowSchema, type BrowserApi, type CaptionRow } from './browser';

/**
 * Detached windows (ADR-0039): the browser and the subtitles, each in a small window of its own on
 * top of every other app.
 */
export const FLOAT_IPC = {
  getPrefs: 'floats:getPrefs',
  setPrefs: 'floats:setPrefs',
  prefs: 'floats:prefs',
  setCaptions: 'floats:setCaptions',
  setLive: 'floats:setLive',
} as const;

/**
 * The captions pages have no preload. Their one button changes the page's hash to this (and a number,
 * so it works again), and main hears of it: into a window of their own, or back.
 */
export const CAPTIONS_MOVE_HASH = '#move-';

/** Only between main and the page of the browser's own window. */
export const FLOAT_BROWSER_IPC = {
  /** Put the website back into the main window. */
  attach: 'floats:attach',
  /** The lock key was pressed while its website had the keyboard. */
  toggleLock: 'floats:toggleLock',
  getIndicators: 'floats:getIndicators',
  indicators: 'floats:indicators',
} as const;

export const floatPrefsSchema = z.strictObject({
  /** The browser opens in its own window. */
  browser: z.boolean(),
  /** Subtitles show in their own window. */
  captions: z.boolean(),
  /** Solid panels in every window, in place of frosted glass. */
  plainPanels: z.boolean(),
});
export type FloatPrefs = z.infer<typeof floatPrefsSchema>;
export const DEFAULT_FLOAT_PREFS: Readonly<FloatPrefs> = {
  browser: false,
  captions: false,
  plainPanels: true,
};
export const floatPrefsUpdateSchema = floatPrefsSchema.partial();
export type FloatPrefsUpdate = z.infer<typeof floatPrefsUpdateSchema>;

const pixel = z.number().int().min(-100_000).max(100_000);
const size = z.number().int().min(100).max(20_000);
/**
 * Where the windows were last; null for the first place. The subtitles window keeps its bottom edge,
 * because it grows upwards.
 */
export const floatPlacesSchema = z.object({
  browser: z.object({ x: pixel, y: pixel, width: size, height: size }).nullable(),
  captions: z.object({ x: pixel, bottom: pixel }).nullable(),
});
export type FloatPlaces = z.infer<typeof floatPlacesSchema>;

/** What the subtitles window shows; empty hides it. */
export const floatCaptionsSchema = z.array(captionRowSchema).max(3);

/** What is live in the call; the browser's own window shows it too. */
export const floatLiveSchema = z.strictObject({
  mic: z.boolean(),
  camera: z.boolean(),
  sharing: z.boolean(),
});
export type FloatLive = z.infer<typeof floatLiveSchema>;
export const floatIndicatorsSchema = floatLiveSchema.extend({
  /** HostBridge, all its windows, is hidden from screen share. */
  hidden: z.boolean(),
  /** As in `FloatPrefs`. */
  plainPanels: z.boolean(),
  /** Clicks pass through both windows: the key that ends it. Null while they do not. */
  clickThroughKey: z.string().max(64).nullable(),
});
export type FloatIndicators = z.infer<typeof floatIndicatorsSchema>;

/** In the app page. */
export interface FloatsApi {
  getPrefs(): Promise<FloatPrefs>;
  /** Changes only the given settings, at once. */
  setPrefs(prefs: FloatPrefsUpdate): Promise<FloatPrefs>;
  onPrefs(listener: (prefs: FloatPrefs) => void): () => void;
  setCaptions(rows: CaptionRow[]): Promise<void>;
  setLive(live: FloatLive): Promise<void>;
}

/** All that the page of the browser's own window can do. */
export interface FloatBrowserApi extends Pick<
  BrowserApi,
  'getState' | 'onState' | 'navigate' | 'command' | 'setBounds' | 'close'
> {
  attach(): Promise<void>;
  onToggleLock(listener: () => void): () => void;
  getIndicators(): Promise<FloatIndicators>;
  onIndicators(listener: (indicators: FloatIndicators) => void): () => void;
}
