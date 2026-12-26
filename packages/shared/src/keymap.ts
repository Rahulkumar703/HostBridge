import { z } from 'zod';

/** Actions that have a remappable key. */
export const KEYMAP_ACTIONS = [
  'toggleWindow',
  'toggleMicrophone',
  'toggleCamera',
  'toggleLock',
  'toggleSubtitles',
  'moveToCorner',
  'cycleSize',
  'nudgeLeft',
  'nudgeRight',
  'nudgeUp',
  'nudgeDown',
  'opacityUp',
  'opacityDown',
  'toggleClickThrough',
  'toggleCaptureVisibility',
  'pauseOnTopForScreenshot',
  'browserScrollUp',
  'browserScrollDown',
  'browserSendScreen',
] as const;
export type KeymapAction = (typeof KEYMAP_ACTIONS)[number];

/** Window keys: global, so they work from any app (D-21). The others are in-app keys. */
export const GLOBAL_KEYMAP_ACTIONS = [
  'toggleWindow',
  'moveToCorner',
  'cycleSize',
  'nudgeLeft',
  'nudgeRight',
  'nudgeUp',
  'nudgeDown',
  'opacityUp',
  'opacityDown',
  'toggleClickThrough',
  'toggleCaptureVisibility',
  'pauseOnTopForScreenshot',
  'browserScrollUp',
  'browserScrollDown',
  'browserSendScreen',
] as const satisfies readonly KeymapAction[];
export type GlobalKeymapAction = (typeof GLOBAL_KEYMAP_ACTIONS)[number];

export function isGlobalAction(action: KeymapAction): action is GlobalKeymapAction {
  return (GLOBAL_KEYMAP_ACTIONS as readonly string[]).includes(action);
}

/** toggleWindow and the window keys are global (work while hidden or in another app). */
export const DEFAULT_KEYMAP: Readonly<Record<KeymapAction, string>> = {
  toggleWindow: 'Control+\\',
  toggleMicrophone: 'Control+D',
  toggleCamera: 'Control+E',
  toggleLock: 'Control+L',
  /** S for "subtitles": turns subtitles on or off. In-app only. */
  toggleSubtitles: 'Control+Shift+S',
  moveToCorner: 'Control+Alt+C',
  cycleSize: 'Control+Alt+S',
  nudgeLeft: 'Control+Alt+Left',
  nudgeRight: 'Control+Alt+Right',
  nudgeUp: 'Control+Alt+Up',
  nudgeDown: 'Control+Alt+Down',
  opacityUp: 'Control+Alt+=',
  opacityDown: 'Control+Alt+-',
  toggleClickThrough: 'Control+Alt+T',
  /** H for "hide from screen share". Not used by another default key; rarely taken by other apps. */
  toggleCaptureVisibility: 'Control+Alt+H',
  /** P for "pause on top": lowers the window for a screenshot with the Windows snipping tool. */
  pauseOnTopForScreenshot: 'Control+Alt+P',
  /** U for up, D for down: scroll the website in the browser. */
  browserScrollUp: 'Control+Alt+U',
  browserScrollDown: 'Control+Alt+D',
  /** Sends a picture of the screen to ChatGPT in the browser. */
  browserSendScreen: 'Control+Alt+Enter',
};

/**
 * Per-mapping on/off switch. A disabled mapping has no key registered (global) or handled (in-app)
 * and can never conflict. Everything is on except the capture-visibility key, which the user opts into.
 */
export const DEFAULT_KEY_ENABLED: Readonly<Record<KeymapAction, boolean>> = {
  toggleWindow: true,
  toggleMicrophone: true,
  toggleCamera: true,
  toggleLock: true,
  toggleSubtitles: true,
  moveToCorner: true,
  cycleSize: true,
  nudgeLeft: true,
  nudgeRight: true,
  nudgeUp: true,
  nudgeDown: true,
  opacityUp: true,
  opacityDown: true,
  toggleClickThrough: true,
  toggleCaptureVisibility: false,
  pauseOnTopForScreenshot: true,
  browserScrollUp: true,
  browserScrollDown: true,
  browserSendScreen: true,
};

export type KeyEnabled = Record<KeymapAction, boolean>;
export const keyEnabledSchema = z.record(
  z.enum(KEYMAP_ACTIONS),
  z.boolean(),
) as z.ZodType<KeyEnabled>;

/** `keymap:setEnabled` payload. */
export const setKeyEnabledPayloadSchema = z.object({
  action: z.enum(KEYMAP_ACTIONS),
  enabled: z.boolean(),
});

/** `unavailable`: another app owns the key (the mapping stays off), or the choice could not be saved. */
export const setKeyEnabledResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), enabled: keyEnabledSchema }),
  z.object({ ok: z.literal(false), reason: z.literal('unavailable'), enabled: keyEnabledSchema }),
]);
export type SetKeyEnabledResult = z.infer<typeof setKeyEnabledResultSchema>;

export const keymapActionSchema = z.enum(KEYMAP_ACTIONS);

/** Action -> accelerator (Electron accelerator syntax, limited by `isValidAccelerator`). */
export const keymapSchema = z.record(keymapActionSchema, z.string().max(40)) as z.ZodType<
  Record<KeymapAction, string>
>;
export type Keymap = Record<KeymapAction, string>;

const MODIFIERS = ['Control', 'Alt', 'Shift'] as const;
const KEY_PATTERN = /^(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Left|Right|Up|Down|Enter|[\\/;',.\-=[\]`])$/;

/** Splits into modifiers and key, or null if the syntax is not allowed. */
function parse(accelerator: string): { modifiers: string[]; key: string } | null {
  if (typeof accelerator !== 'string') return null;
  // A literal "+" key is not allowed, so a plain split is safe.
  const parts = accelerator.split('+');
  const key = parts.pop() as string;
  if (!KEY_PATTERN.test(key)) return null;
  if (parts.length < 1 || parts.length > 3) return null;
  if (new Set(parts).size !== parts.length) return null;
  if (!parts.every((p) => (MODIFIERS as readonly string[]).includes(p))) return null;
  if (!parts.includes('Control') && !parts.includes('Alt')) return null;
  if (key === 'Enter' && !parts.includes('Alt')) return null; // Control+Enter sends in many apps
  return { modifiers: parts, key };
}

/**
 * True for 1-3 modifiers (Control, Alt, Shift; at least one of Control or Alt) plus exactly one
 * key from A-Z, 0-9, F1-F12, the arrow keys, Enter (with Alt) or \ / ; ' , . - = [ ] `. No Meta/Super.
 */
export function isValidAccelerator(accelerator: string): boolean {
  return parse(accelerator) !== null;
}

/** Same key in a fixed modifier order, so "Alt+Control+D" equals "Control+Alt+D". */
export function normalizeAccelerator(accelerator: string): string {
  const p = parse(accelerator);
  if (!p) return accelerator;
  return [...MODIFIERS.filter((m) => p.modifiers.includes(m)), p.key].join('+');
}

/** Display text, for example "Control+\" becomes "Ctrl + \". */
export function formatAccelerator(accelerator: string): string {
  return accelerator
    .split('+')
    .map((t) => (t === 'Control' ? 'Ctrl' : t))
    .join(' + ');
}

const PUNCTUATION_CODES: Record<string, string> = {
  Backslash: '\\',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backquote: '`',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
};

/**
 * Accelerator for a key press, or null if it is not a valid shortcut (modifier alone, no Control
 * or Alt, unsupported key). Uses `code`, so keyboard layout and Shift do not change the key.
 */
export function acceleratorFromKeyEvent(e: {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): string | null {
  let key: string | undefined;
  const letter = /^Key([A-Z])$/.exec(e.code);
  const digit = /^Digit([0-9])$/.exec(e.code);
  if (letter) key = letter[1];
  else if (digit) key = digit[1];
  else if (/^F(?:[1-9]|1[0-2])$/.test(e.code)) key = e.code;
  else key = PUNCTUATION_CODES[e.code];
  if (!key) return null;
  const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(
    Boolean,
  ) as string[];
  const accelerator = [...mods, key].join('+');
  return isValidAccelerator(accelerator) ? accelerator : null;
}

/** `keymap:set` payload. `accelerator: null` resets the action to its default. */
export const setShortcutPayloadSchema = z.object({
  action: keymapActionSchema,
  accelerator: z.string().max(40).nullable(),
});

export const setShortcutResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), keymap: keymapSchema }),
  z.object({ ok: z.literal(false), reason: z.enum(['invalid', 'duplicate', 'unavailable']) }),
]);
export type SetShortcutResult = z.infer<typeof setShortcutResultSchema>;
