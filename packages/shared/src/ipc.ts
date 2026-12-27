import { z } from 'zod';
import { roomCodeSchema } from './room-code';
import { authUserSchema, loginRequestSchema, registerRequestSchema } from './auth';
import type {
  CheckServerAddressResult,
  EnvironmentSelection,
  EnvironmentState,
  ServerListResult,
  SetEnvironmentSelectionResult,
} from './environments';
import type { BrowserApi } from './browser';
import type { FloatsApi } from './floats';
import type { HistoryApi } from './history';
import type { SubtitlesApi } from './subtitles';
import type { UpdatesApi } from './update';
import type {
  KeyEnabled,
  Keymap,
  KeymapAction,
  SetKeyEnabledResult,
  SetShortcutResult,
} from './keymap';

/** IPC channel names, `domain:action`. Every channel needs a schema here before it is used. */
/** Call alert switches (ADR-0029): the popup starts on, notifications, hidden check and sounds off. */
export const alertPrefsSchema = z.object({
  popup: z.boolean(),
  notifications: z.boolean(),
  hiddenCheck: z.boolean(),
  /** The app's own sounds: calls and the connection. */
  sounds: z.boolean(),
});
export type AlertPrefsValue = z.infer<typeof alertPrefsSchema>;
/** Defaults for a person who never saved: the call popup is on (ADR-0029 amendment), the rest off. */
export const DEFAULT_ALERT_PREFS: AlertPrefsValue = {
  popup: true,
  notifications: false,
  hiddenCheck: false,
  sounds: false,
};

export const IPC = {
  getAppInfo: 'app:getInfo',
  getConfig: 'app:getConfig',
  getEnvironmentState: 'environment:getState',
  setEnvironmentSelection: 'environment:setSelection',
  checkServerAddress: 'environment:checkAddress',
  checkServer: 'environment:checkServer',
  getAlertPrefs: 'alerts:get',
  setAlertPrefs: 'alerts:set',
  addServer: 'environment:addServer',
  removeServer: 'environment:removeServer',
  restartApp: 'app:restart',
  login: 'auth:login',
  register: 'auth:register',
  refreshSession: 'auth:refreshSession',
  clearRefreshToken: 'auth:clear',
  listCaptureSources: 'capture:listSources',
  selectCaptureSource: 'capture:selectSource',
  armComputerSound: 'capture:armComputerSound',
  copyText: 'clipboard:copyText',
  copySubtitleText: 'clipboard:copySubtitleText',
  getKeymap: 'keymap:get',
  setShortcut: 'keymap:set',
  getKeyEnabled: 'keymap:getEnabled',
  setKeyEnabled: 'keymap:setEnabled',
  setContentProtection: 'app:setContentProtection',
  setOpacity: 'app:setOpacity',
  opacityChanged: 'app:opacityChanged',
  setClickThrough: 'window:setClickThrough',
  clickThroughChanged: 'window:clickThroughChanged',
  getAlwaysOnTop: 'window:getAlwaysOnTop',
  setAlwaysOnTop: 'window:setAlwaysOnTop',
  windowVisibility: 'window:visibility',
  takePendingLink: 'app:takePendingLink',
  joinLink: 'app:joinLink',
  windowControl: 'window:control',
  getWindowState: 'window:getState',
  windowState: 'window:state',
  log: 'app:log',
  openLogs: 'app:openLogs',
  openExternalLink: 'app:openExternalLink',
  subtitlesStart: 'subtitles:start',
  subtitlesStop: 'subtitles:stop',
  subtitlesGetStatus: 'subtitles:getStatus',
  subtitlesStatus: 'subtitles:status',
  subtitlesPort: 'subtitles:port',
  subtitlesListModels: 'subtitles:listModels',
  subtitlesSelectModel: 'subtitles:selectModel',
  subtitlesDownloadModel: 'subtitles:downloadModel',
  subtitlesCancelDownload: 'subtitles:cancelDownload',
  subtitlesRemoveModel: 'subtitles:removeModel',
  subtitlesModelInfo: 'subtitles:modelInfo',
  subtitlesGetCloudState: 'subtitles:getCloudState',
  subtitlesSetEngine: 'subtitles:setEngine',
  subtitlesAddKey: 'subtitles:addKey',
  subtitlesRenameKey: 'subtitles:renameKey',
  subtitlesRemoveKey: 'subtitles:removeKey',
  subtitlesMoveKey: 'subtitles:moveKey',
  subtitlesRecheckKeys: 'subtitles:recheckKeys',
  subtitlesCloudState: 'subtitles:cloudState',
  updatesGetStatus: 'updates:getStatus',
  updatesCheck: 'updates:check',
  updatesDownload: 'updates:download',
  updatesInstall: 'updates:install',
  updatesStatus: 'updates:status',
} as const;

/**
 * One line for the app's log file (written by the main process). Only short facts: event names,
 * ids, error names and counts. Never tokens, passwords, room codes or message bodies.
 */
export const logEntrySchema = z.object({
  level: z.enum(['debug', 'info', 'warn', 'error']),
  scope: z.string().min(1).max(40),
  message: z.string().min(1).max(300),
  data: z
    .record(z.string().max(40), z.union([z.string().max(300), z.number(), z.boolean(), z.null()]))
    .optional(),
});
/** True if the log folder was opened. */
export const openLogsResultSchema = z.boolean();

/**
 * Fixed list of pages the UI may ask the main process to open in the default browser. The UI sends
 * only an id, never an address; main maps the id to an https URL.
 */
export const EXTERNAL_LINK_IDS = ['get-assemblyai-key'] as const;
export const externalLinkIdSchema = z.enum(EXTERNAL_LINK_IDS);
export type ExternalLinkId = z.infer<typeof externalLinkIdSchema>;
export type LogEntry = z.infer<typeof logEntrySchema>;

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
export const windowStateSchema = z.object({
  maximized: z.boolean(),
  /** True while the window is hidden from screen capture (content protection). */
  captureHidden: z.boolean(),
});
export type WindowState = z.infer<typeof windowStateSchema>;

/** On or off for keeping the window above other windows. Returns the state in effect. */
export const alwaysOnTopPayloadSchema = z.boolean();

/**
 * Sent by main when the window is hidden, shown, minimized or restored. `visible` is false while
 * the window is hidden or minimized, so the page can stop decoding video (audio goes on; NFR-05).
 */
export const windowVisibilitySchema = z.object({ visible: z.boolean() });
export type WindowVisibility = z.infer<typeof windowVisibilitySchema>;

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

/** Sign-in and registration are done by main, so the refresh token never reaches the page. */
export const loginPayloadSchema = loginRequestSchema;
export const registerPayloadSchema = registerRequestSchema;
export const signInResultSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    accessToken: z.string().min(1).max(4000),
    expiresAt: z.number().int().positive(),
    user: authUserSchema,
  }),
  /** The API refused or could not be reached. `httpStatus` is 0 when it was not reached. */
  z.object({ status: z.literal('failed'), httpStatus: z.number().int().min(0).max(599) }),
]);
export type SignInResult = z.infer<typeof signInResultSchema>;

/**
 * Answer of a session refresh done by the main process (audit decision C). The refresh token never
 * leaves main after sign-in: the page only gets the short-lived access token, when it ends (epoch
 * milliseconds) and who is signed in.
 */
export const refreshSessionResultSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    accessToken: z.string().min(1).max(4000),
    expiresAt: z.number().int().positive(),
    user: authUserSchema,
  }),
  /** No saved sign-in, or the server ended it (the saved token is already removed). */
  z.object({ status: z.literal('signed_out') }),
  /** The service could not be reached; the saved sign-in is kept. */
  z.object({ status: z.literal('unreachable') }),
]);
export type RefreshSessionResult = z.infer<typeof refreshSessionResultSchema>;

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

/** Longest subtitle text (a line or the whole transcript) the UI may copy. */
export const COPY_SUBTITLE_TEXT_MAX = 4000;
/** Subtitle text for the clipboard: plain string, newline allowed, no other control characters. Write only. */
export const copySubtitleTextSchema = z
  .string()
  .min(1)
  .max(COPY_SUBTITLE_TEXT_MAX)
  .refine((s) => {
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if ((c < 32 && c !== 10) || c === 127) return false;
    }
    return true;
  }, 'control characters are not allowed');

export const selectCaptureSourceResultSchema = z.boolean();
export const armComputerSoundResultSchema = z.boolean();

/** The only object the preload script exposes to the renderer (`window.hostbridge`). */
export interface HostBridgeApi {
  /** Local live subtitles (ADR-0016). */
  subtitles: SubtitlesApi;
  /** Owner room history and subtitle preferences (off by default). */
  history: HistoryApi;
  /** App updates from GitHub Releases (ADR-0017). */
  updates: UpdatesApi;
  /** Browser mode: a website inside the app window (ADR-0033). */
  browser: BrowserApi;
  /** The browser and the subtitles in windows of their own (ADR-0039). */
  floats: FloatsApi;
  getAppInfo(): Promise<AppInfo>;
  /** Adds one line to the app's log file. Never rejects the caller's flow; failures are ignored. */
  log(entry: LogEntry): Promise<void>;
  /** Opens the folder with the log files and crash reports in Explorer. True if it opened. */
  openLogs(): Promise<boolean>;
  /** Opens one of a fixed list of help pages in the default browser (by id, never an address). */
  openExternalLink(id: ExternalLinkId): Promise<void>;
  getConfig(): Promise<AppConfig>;
  /** The built-in server, the servers the user added, the selected one and the one in use. */
  getEnvironmentState(): Promise<EnvironmentState>;
  /** Saves the selected server (by id; one server for the API and LiveKit). Applies at the next start. */
  setEnvironmentSelection(selection: EnvironmentSelection): Promise<SetEnvironmentSelectionResult>;
  /** Asks the health API of a typed address (name or IP, optional :port) if it answers. */
  checkServerAddress(address: string): Promise<CheckServerAddressResult>;
  /** Asks the health API of the built-in or a saved server (by id) if it answers. */
  checkServer(serverId: string): Promise<CheckServerAddressResult>;
  /** Reads the call alert switches (all OFF by default, ADR-0029). */
  getAlertPrefs(): Promise<AlertPrefsValue>;
  /** Saves the call alert switches; main applies the notification permission from them. */
  setAlertPrefs(prefs: AlertPrefsValue): Promise<AlertPrefsValue>;
  /** Saves a server address (checked first unless `force`). Returns the new list. */
  addServer(address: string, force: boolean): Promise<ServerListResult>;
  /** Removes a saved server (the selection falls back to the built-in one). Returns the new list. */
  removeServer(serverId: string): Promise<ServerListResult>;
  /** Restarts the app (relaunch, then quit). */
  restartApp(): Promise<void>;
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
  /** Whether the window stays above other windows (on by default). */
  getAlwaysOnTop(): Promise<boolean>;
  /** Turns always-on-top on or off at once and remembers it. Resolves the state now in effect. */
  setAlwaysOnTop(on: boolean): Promise<boolean>;
  /** Called when the window is hidden, shown, minimized or restored. Returns an unsubscribe. */
  onWindowVisibility(listener: (state: WindowVisibility) => void): () => void;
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
  /** Main signs in with the API and saves the refresh token itself; returns no refresh token. */
  login(email: string, password: string): Promise<SignInResult>;
  /** Main registers with the API and saves the refresh token itself; returns no refresh token. */
  register(email: string, password: string, displayName: string): Promise<SignInResult>;
  /** Main refreshes the saved sign-in with the API and returns only the access token. */
  refreshSession(): Promise<RefreshSessionResult>;
  /** Signs out: main tells the API, then deletes the saved refresh token. */
  clearRefreshToken(): Promise<void>;
  listCaptureSources(): Promise<CaptureSource[]>;
  /** Resolves true if stored. The next getDisplayMedia call within ~10 s gets this source. */
  selectCaptureSource(id: string): Promise<boolean>;
  /**
   * Call only from a user click. Stores a one-time, ~10 s grant so the next getDisplayMedia call
   * can capture this PC's sound (Windows loopback) without video. Resolves true when stored.
   */
  armComputerSound(): Promise<boolean>;
  /** Copies short text (a room code) to the clipboard. */
  copyText(text: string): Promise<void>;
  /** Copies subtitle text (up to 4000 characters, newlines allowed) to the clipboard. */
  copySubtitleText(text: string): Promise<void>;
  /** The current key map (defaults merged with the user's choices). */
  getKeymap(): Promise<Keymap>;
  /** Remaps one action; `null` resets it to its default. */
  setShortcut(action: KeymapAction, accelerator: string | null): Promise<SetShortcutResult>;
  /** Which mappings are switched on. A switched-off mapping has no key and never conflicts. */
  getKeyEnabled(): Promise<KeyEnabled>;
  /**
   * Switches one mapping on or off and remembers it. Switching on fails (`ok: false`) if another app
   * owns the key; the mapping then stays off. The result always carries the state now in effect.
   * In-app mappings (mic, camera, lock) are only stored: the page must honour `enabled`.
   */
  setKeyEnabled(action: KeymapAction, enabled: boolean): Promise<SetKeyEnabledResult>;
}
