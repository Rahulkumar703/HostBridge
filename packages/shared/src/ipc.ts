import { z } from 'zod';
import { roomCodeSchema } from './room-code';
import type { Keymap, KeymapAction, SetShortcutResult } from './keymap';

/** IPC channel names, `domain:action`. Every channel needs a schema here before it is used. */
export const IPC = {
  getAppInfo: 'app:getInfo',
  getConfig: 'app:getConfig',
  saveRefreshToken: 'auth:saveRefreshToken',
  loadRefreshToken: 'auth:loadRefreshToken',
  clearRefreshToken: 'auth:clear',
  listCaptureSources: 'capture:listSources',
  selectCaptureSource: 'capture:selectSource',
  copyText: 'clipboard:copyText',
  getKeymap: 'keymap:get',
  setShortcut: 'keymap:set',
  setContentProtection: 'app:setContentProtection',
  setOpacity: 'app:setOpacity',
  opacityChanged: 'app:opacityChanged',
  setClickThrough: 'window:setClickThrough',
  clickThroughChanged: 'window:clickThroughChanged',
  takePendingLink: 'app:takePendingLink',
  joinLink: 'app:joinLink',
  windowControl: 'window:control',
  getWindowState: 'window:getState',
  windowState: 'window:state',
} as const;

/** On or off for hiding the window from screen capture. Returns the state now in effect. */
export const contentProtectionPayloadSchema = z.boolean();

/**
 * Window opacity, 1 = solid. The lowest value keeps the window clearly visible, so it can never
 * be made invisible by accident (FR-10).
 */
export const MIN_WINDOW_OPACITY = 0.3;
export const opacityPayloadSchema = z.number().min(MIN_WINDOW_OPACITY).max(1);

/**
 * A room code from a `hostbridge://join/<code>` link. Main parses the link; the renderer only
 * ever receives an already validated code, and only uses it to fill in the join screen.
 */
export const joinLinkCodeSchema = roomCodeSchema;
export const pendingLinkResultSchema = roomCodeSchema.nullable();

/** What the window's own title bar buttons can ask main to do. */
export const windowControlSchema = z.enum(['minimize', 'toggleMaximize', 'close']);
export type WindowControl = z.infer<typeof windowControlSchema>;
/** Whether the window is maximized (the title bar shows Maximize or Restore). */
export const windowStateSchema = z.object({ maximized: z.boolean() });
export type WindowState = z.infer<typeof windowStateSchema>;

/** On or off for click-through (mouse clicks pass to the windows behind). Returns the state in effect. */
export const clickThroughPayloadSchema = z.boolean();

/** Anything with a `parse` method that throws on invalid input (a Zod schema fits). */
export interface Schema<T> {
  parse(data: unknown): T;
}

/** Schema for channels that take no payload. */
export const noPayloadSchema = z.undefined();

export const appInfoSchema = z.object({
  name: z.string(),
  version: z.string(),
  platform: z.string(),
  /** Whether the window is excluded from screen capture right now. */
  contentProtection: z.boolean(),
  /** Window opacity now in effect, from MIN_WINDOW_OPACITY to 1. */
  opacity: opacityPayloadSchema,
  /** Whether clicks pass through the window right now. Always off when the app starts. */
  clickThrough: z.boolean(),
});

export type AppInfo = z.infer<typeof appInfoSchema>;

/** Values the renderer needs from the main process's build-time configuration. */
export const appConfigSchema = z.object({
  /** Base URL of the HostBridge API, for example http://127.0.0.1:8787 (no trailing path). */
  apiUrl: z.string().regex(/^https?:\/\//, 'Expected an http:// or https:// URL'),
  /** LiveKit signaling URL (ws:// or wss://). A token that points elsewhere is refused. */
  livekitUrl: z.string().regex(/^wss?:\/\//, 'Expected a ws:// or wss:// URL'),
});

export type AppConfig = z.infer<typeof appConfigSchema>;

/**
 * The refresh token is kept encrypted by the main process (Windows DPAPI through Electron's
 * safeStorage). The renderer never sees any key; it only hands over and asks for the token.
 */
export const refreshTokenPayloadSchema = z.string().min(20).max(200);
/** True if the token was stored. False if encryption is not available on this PC. */
export const saveRefreshTokenResultSchema = z.boolean();
export const loadRefreshTokenResultSchema = z.string().min(20).max(200).nullable();

/** A screen or window the user can share. The thumbnail is a small `data:image/` URL. */
export const captureSourceSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().max(500),
  kind: z.enum(['screen', 'window']),
  thumbnail: z.string().max(500_000).startsWith('data:image/'),
});
export type CaptureSource = z.infer<typeof captureSourceSchema>;
export const captureSourcesResultSchema = z.array(captureSourceSchema).max(100);

/** Id of a source returned by the last listing. The main process rejects any other id. */
export const captureSourceIdSchema = z.string().min(1).max(200);
/** True if the selection was stored (valid for a few seconds, one use). */
/** Short text the UI may put on the clipboard (a room code). Write only; the UI can never read it. */
export const copyTextSchema = z.string().min(1).max(64);

export const selectCaptureSourceResultSchema = z.boolean();

/** The only object the preload script exposes to the renderer (`window.hostbridge`). */
export interface HostBridgeApi {
  getAppInfo(): Promise<AppInfo>;
  getConfig(): Promise<AppConfig>;
  /** Hides or shows this window in screen capture. Resolves the state now in effect. */
  setContentProtection(enabled: boolean): Promise<boolean>;
  /** Minimizes, maximizes or restores, or closes (which ends the app) the window. */
  controlWindow(action: WindowControl): Promise<void>;
  getWindowState(): Promise<WindowState>;
  /** Called when the window is maximized or restored. Returns an unsubscribe. */
  onWindowState(listener: (state: WindowState) => void): () => void;
  /**
   * Turns click-through on or off. Resolves the state now in effect: turning it on is refused (false)
   * while the toggle key is not registered or the window is hidden, so the window can always be reached again.
   */
  setClickThrough(on: boolean): Promise<boolean>;
  /** Called when click-through changes (key, Settings or a second start). Returns an unsubscribe. */
  onClickThroughChange(listener: (on: boolean) => void): () => void;
  /** Called when a shortcut changes the window opacity, so the slider follows. Returns an unsubscribe. */
  onOpacityChange(listener: (opacity: number) => void): () => void;
  /** The link that started the app, if any (once). Fills in the join screen; never joins. */
  takePendingJoinCode(): Promise<string | null>;
  /** Called with the room code when a link is opened while the app runs. Returns an unsubscribe. */
  onJoinLink(listener: (code: string) => void): () => void;
  /** Sets how see-through the whole window is (0.3 to 1). Resolves the value now in effect. */
  setOpacity(opacity: number): Promise<number>;
  saveRefreshToken(token: string): Promise<boolean>;
  loadRefreshToken(): Promise<string | null>;
  clearRefreshToken(): Promise<void>;
  listCaptureSources(): Promise<CaptureSource[]>;
  /** Resolves true if stored. The next getDisplayMedia call within ~10 s gets this source. */
  selectCaptureSource(id: string): Promise<boolean>;
  /** Copies short text (a room code) to the clipboard. */
  copyText(text: string): Promise<void>;
  /** The current key map (defaults merged with the user's choices). */
  getKeymap(): Promise<Keymap>;
  /** Remaps one action; `null` resets it to its default. */
  setShortcut(action: KeymapAction, accelerator: string | null): Promise<SetShortcutResult>;
}
