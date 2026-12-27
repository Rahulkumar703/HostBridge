import { z } from 'zod';
import { GLOBAL_KEYMAP_ACTIONS, KEYMAP_ACTIONS } from './keymap';

/**
 * Browser mode (ADR-0033): a website shown inside the app window, in its own process and its own
 * saved session. The page only ever sends these small, checked messages; it never touches the website.
 */
export const BROWSER_IPC = {
  open: 'browser:open',
  close: 'browser:close',
  setBounds: 'browser:setBounds',
  navigate: 'browser:navigate',
  command: 'browser:command',
  getState: 'browser:getState',
  state: 'browser:state',
  shortcut: 'browser:shortcut',
  getPrefs: 'browser:getPrefs',
  setPrefs: 'browser:setPrefs',
  clearData: 'browser:clearData',
  setCaptions: 'browser:setCaptions',
  captionDrag: 'browser:captionDrag',
} as const;

const MAX_PIXELS = 20_000;
const pixel = z.number().int().min(0).max(MAX_PIXELS);

/**
 * Where the website is drawn, in window pixels (CSS pixels of the app page). `null` hides it: the
 * website is always drawn above the app page, so it is hidden while a dialog or menu is open.
 */
export const browserBoundsSchema = z
  .strictObject({
    x: pixel,
    y: pixel,
    width: pixel,
    height: pixel,
    /** Nothing but the website is on screen (full window and locked): Escape must reach the app. */
    bare: z.boolean().optional(),
  })
  .nullable();
export type BrowserBounds = z.infer<typeof browserBoundsSchema>;

/** What the person typed in the address bar. Main decides if it is an address or a search. */
export const browserAddressSchema = z.string().trim().min(1).max(2048);
/** False if the text is an address that may not be opened (only http and https are). */
export const browserNavigateResultSchema = z.boolean();

export const browserCommandSchema = z.enum([
  'back',
  'forward',
  'reload',
  'stop',
  /** Shows the app's own home page. The website stays loaded behind it, silent; Back returns. */
  'home',
  'exitFullScreen',
]);
export type BrowserCommand = z.infer<typeof browserCommandSchema>;

/** Subtitles into ChatGPT. `off`: nothing leaves the app. `send`: finished lines are sent. */
export const chatPasteModeSchema = z.enum(['off', 'send']);
export type ChatPasteMode = z.infer<typeof chatPasteModeSchema>;

/**
 * What pasting is doing now. `elsewhere`: the open page is not ChatGPT. `busy`: ChatGPT is still
 * answering, lines wait. `draft`: the message box already has text, so nothing is sent over it.
 * `paused`: the message box was not found (the page changed, or a check is showing).
 */
export const chatPasteStatusSchema = z.enum([
  'off',
  'elsewhere',
  'ready',
  'busy',
  'draft',
  'paused',
  /** The website asks if you are human (Cloudflare). */
  'check',
]);
export type ChatPasteStatus = z.infer<typeof chatPasteStatusSchema>;

/**
 * `added`: the picture is in the message box, but was not sent (the person was typing, or ChatGPT was
 * not ready). `no-chat`: ChatGPT is not on screen in the browser.
 */
export const screenshotStatusSchema = z.enum(['sending', 'sent', 'added', 'no-chat', 'failed']);

/** Text set by websites (address, title) is untrusted: plain text only, shortened by main. */
export const browserStateSchema = z.strictObject({
  /** True between open and close (also while hidden by a dialog). */
  open: z.boolean(),
  /** The website is in a window of its own (ADR-0039), not in the app window. */
  detached: z.boolean(),
  url: z.string().max(2048),
  title: z.string().max(300),
  /**
   * Where the website really is (its host, or "Not secure - host"), for the title bar: the address
   * bar hides itself, and a page could draw a false one. Empty on the home page.
   */
  site: z.string().max(100),
  loading: z.boolean(),
  canGoBack: z.boolean(),
  canGoForward: z.boolean(),
  /** `load`: the page could not be loaded. `crashed`: its process ended; reload starts it again. */
  error: z.enum(['load', 'crashed']).nullable(),
  /** The app's own home page is showing: the app page draws it and the website is hidden. */
  home: z.boolean(),
  /** A website asked for full screen (a video, for example): it gets all the room below the title bar. */
  fullScreen: z.boolean(),
  /**
   * Where the mouse last was over the website: at its `top` edge (the hidden address bar may come
   * back) or `inside`. The app page cannot see the mouse there. Null: not over the website yet.
   */
  pointer: z.enum(['top', 'bottom', 'inside']).nullable(),
  pasteMode: chatPasteModeSchema,
  pasteStatus: chatPasteStatusSchema,
  /** How sending a screenshot to ChatGPT goes; null shortly after it ended. */
  screenshot: screenshotStatusSchema.nullable(),
});
export type ScreenshotStatus = z.infer<typeof screenshotStatusSchema>;
export type BrowserState = z.infer<typeof browserStateSchema>;

export const CLOSED_BROWSER_STATE: Readonly<BrowserState> = {
  open: false,
  detached: false,
  url: '',
  title: '',
  site: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  error: null,
  home: false,
  fullScreen: false,
  pointer: null,
  pasteMode: 'off',
  pasteStatus: 'off',
  screenshot: null,
};

/** Keys the app page handles itself (microphone, camera, lock, ...). */
export type InAppKeymapAction = Exclude<
  (typeof KEYMAP_ACTIONS)[number],
  (typeof GLOBAL_KEYMAP_ACTIONS)[number]
>;
export const IN_APP_KEYMAP_ACTIONS = KEYMAP_ACTIONS.filter(
  (action) => !(GLOBAL_KEYMAP_ACTIONS as readonly string[]).includes(action),
) as InAppKeymapAction[];

/**
 * An in-app key pressed while the website had the keyboard. Only the name of a matched action is
 * sent, never the key or any other typing.
 */
export const browserShortcutSchema = z.enum(
  IN_APP_KEYMAP_ACTIONS as [InAppKeymapAction, ...InAppKeymapAction[]],
);

export const browserPrefsSchema = z.strictObject({
  /** Keep the website loaded after leaving browser mode (faster to reopen, uses memory). */
  keepLoaded: z.boolean(),
  pasteMode: chatPasteModeSchema,
  /** They read that subtitles go to ChatGPT. Main refuses any mode but `off` without it. */
  pasteNoticeAccepted: z.boolean(),
});
export type BrowserPrefs = z.infer<typeof browserPrefsSchema>;
export const DEFAULT_BROWSER_PREFS: Readonly<BrowserPrefs> = {
  keepLoaded: false,
  pasteMode: 'off',
  pasteNoticeAccepted: false,
};
/** Only what changes: the other settings stay as they are. */
export const browserPrefsUpdateSchema = browserPrefsSchema.partial();
export type BrowserPrefsUpdate = z.infer<typeof browserPrefsUpdateSchema>;

/**
 * Captions drawn over the website. The website is above the app page, so main shows them in a small
 * view of its own, exactly at `rect`: the app page draws (and measures) the same captions behind it.
 */
/** Where the sound comes from. */
export const captionInputSchema = z.enum(['mic', 'screen']);
export type CaptionInput = z.infer<typeof captionInputSchema>;
export const captionRowSchema = z
  .strictObject({
    /** Empty when the speaker is not shown. */
    name: z.string().max(100),
    /** Speaker colour (palette 0 to 7). */
    tone: z.number().int().min(0).max(7),
    /** Empty only while listening. */
    text: z.string().max(1000),
    /** Someone speaks and the words are not there yet: only these icons show. */
    listening: z.array(captionInputSchema).min(1).max(2).optional(),
  })
  .refine((row) => row.text !== '' || row.listening !== undefined);
export type CaptionRow = z.infer<typeof captionRowSchema>;
export const captionViewSchema = z
  .strictObject({
    rect: browserBoundsSchema.unwrap().omit({ bare: true }),
    /** The smaller text for a small window (the view cannot ask its own size). */
    compact: z.boolean(),
    rows: z.array(captionRowSchema).min(1).max(3),
    /** With the button that moves them to a window of their own. */
    canDetach: z.boolean().optional(),
  })
  .nullable();
export type CaptionView = z.infer<typeof captionViewSchema>;
/** The person drags the captions: how far since the last message, in pixels, down is positive. */
export const captionDragSchema = z.strictObject({ dy: z.number().finite(), done: z.boolean() });
export type CaptionDrag = z.infer<typeof captionDragSchema>;

export interface BrowserApi {
  /** Opens browser mode (hidden until the first bounds). Goes on where it was in this run. */
  open(): Promise<BrowserState>;
  /** Leaves browser mode. The website is closed, or only hidden when `keepLoaded` is on. */
  close(): Promise<void>;
  /** Places the website, or hides it with `null`. */
  setBounds(bounds: BrowserBounds): Promise<void>;
  /** Opens an address, or searches for the text. False if it may not be opened. */
  navigate(address: string): Promise<boolean>;
  command(command: BrowserCommand): Promise<void>;
  getState(): Promise<BrowserState>;
  onState(listener: (state: BrowserState) => void): () => void;
  /** An in-app key was pressed while the website had the keyboard. Returns an unsubscribe. */
  onShortcut(listener: (action: InAppKeymapAction) => void): () => void;
  getPrefs(): Promise<BrowserPrefs>;
  /** Changes only the given settings. Rejects a paste mode before the notice was accepted. */
  setPrefs(prefs: BrowserPrefsUpdate): Promise<BrowserPrefs>;
  /** Captions over the website, or null for none. Hidden whenever the website is hidden. */
  setCaptions(captions: CaptionView): Promise<void>;
  onCaptionDrag(listener: (drag: CaptionDrag) => void): () => void;
  /** Signs out of every website: deletes the browser's cookies, storage and cache only. */
  clearData(): Promise<void>;
}
