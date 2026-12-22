import { describe, expect, it } from 'vitest';
import {
  acceleratorFromKeyEvent,
  DEFAULT_KEYMAP,
  DEFAULT_KEY_ENABLED,
  setKeyEnabledPayloadSchema,
  setKeyEnabledResultSchema,
  formatAccelerator,
  isValidAccelerator,
  keymapSchema,
  KEYMAP_ACTIONS,
  normalizeAccelerator,
  setShortcutPayloadSchema,
  setShortcutResultSchema,
} from './keymap';

const ev = (
  code: string,
  mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey', boolean>> = {},
) => ({
  key: 'x',
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe('arrow keys and window keys', () => {
  it('accepts arrow accelerators and builds them from key events', () => {
    expect(isValidAccelerator('Control+Alt+Left')).toBe(true);
    expect(acceleratorFromKeyEvent(ev('ArrowUp', { ctrlKey: true, altKey: true }))).toBe(
      'Control+Alt+Up',
    );
    expect(acceleratorFromKeyEvent(ev('ArrowDown', { shiftKey: true }))).toBeNull(); // no Ctrl/Alt
  });
  it('has distinct defaults for every action', () => {
    const values = KEYMAP_ACTIONS.map((a) => DEFAULT_KEYMAP[a]);
    expect(new Set(values).size).toBe(values.length);
  });
});

describe('isValidAccelerator', () => {
  it('accepts all defaults', () => {
    for (const a of KEYMAP_ACTIONS) expect(isValidAccelerator(DEFAULT_KEYMAP[a])).toBe(true);
  });
  it.each(['Control+Shift+F12', 'Alt+`', 'Control+Alt+Shift+1', 'Alt+['])('accepts %s', (a) =>
    expect(isValidAccelerator(a)).toBe(true),
  );
  it.each([
    '',
    'D',
    'Shift+D',
    'Control',
    'Control+',
    'Control+Meta+D',
    'Super+D',
    'Control+Control+D',
    'Control+Alt+Shift+Shift+D',
    'Control+F13',
    'Control+Space',
    'Control+d',
    'Control+D+E',
    'Ctrl+D',
    'Control++',
    'Control+Enter',
  ])('rejects %j', (a) => expect(isValidAccelerator(a)).toBe(false));
});

describe('normalize and format', () => {
  it('orders modifiers', () => {
    expect(normalizeAccelerator('Shift+Alt+Control+D')).toBe('Control+Alt+Shift+D');
  });
  it('formats for display', () => {
    expect(formatAccelerator('Control+\\')).toBe('Ctrl + \\');
    expect(formatAccelerator('Control+Alt+D')).toBe('Ctrl + Alt + D');
  });
});

describe('acceleratorFromKeyEvent', () => {
  it('uses code, not the typed character', () => {
    expect(acceleratorFromKeyEvent({ ...ev('KeyD', { ctrlKey: true }), key: 'в' })).toBe(
      'Control+D',
    );
    expect(
      acceleratorFromKeyEvent({ ...ev('Digit1', { altKey: true, shiftKey: true }), key: '!' }),
    ).toBe('Alt+Shift+1');
    expect(acceleratorFromKeyEvent(ev('Backslash', { ctrlKey: true }))).toBe('Control+\\');
    expect(acceleratorFromKeyEvent(ev('F5', { ctrlKey: true }))).toBe('Control+F5');
  });
  it('returns null for unusable presses', () => {
    expect(acceleratorFromKeyEvent(ev('KeyD'))).toBeNull();
    expect(acceleratorFromKeyEvent(ev('KeyD', { shiftKey: true }))).toBeNull();
    expect(acceleratorFromKeyEvent(ev('ControlLeft', { ctrlKey: true }))).toBeNull();
    expect(acceleratorFromKeyEvent(ev('Space', { ctrlKey: true }))).toBeNull();
    expect(acceleratorFromKeyEvent(ev('F13', { ctrlKey: true }))).toBeNull();
  });
});

describe('schemas', () => {
  it('parses the default keymap', () => {
    expect(keymapSchema.parse(DEFAULT_KEYMAP)).toEqual(DEFAULT_KEYMAP);
  });
  it('validates the set payload and result', () => {
    expect(
      setShortcutPayloadSchema.parse({ action: 'toggleLock', accelerator: null }),
    ).toBeTruthy();
    expect(() => setShortcutPayloadSchema.parse({ action: 'other', accelerator: 'x' })).toThrow();
    expect(setShortcutResultSchema.parse({ ok: false, reason: 'duplicate' })).toBeTruthy();
    expect(() => setShortcutResultSchema.parse({ ok: false, reason: 'nope' })).toThrow();
    expect(setShortcutResultSchema.parse({ ok: true, keymap: DEFAULT_KEYMAP })).toBeTruthy();
  });
});

describe('key enabled switches', () => {
  it('defaults every mapping to on except the capture-visibility key', () => {
    for (const action of KEYMAP_ACTIONS) {
      expect(DEFAULT_KEY_ENABLED[action], action).toBe(action !== 'toggleCaptureVisibility');
    }
  });

  it('gives the capture key a valid default that no other mapping uses', () => {
    const key = DEFAULT_KEYMAP.toggleCaptureVisibility;
    expect(key).toBe('Control+Alt+H');
    expect(isValidAccelerator(key)).toBe(true);
    expect(KEYMAP_ACTIONS.filter((a) => DEFAULT_KEYMAP[a] === key)).toEqual([
      'toggleCaptureVisibility',
    ]);
  });

  it('validates the set payload and result', () => {
    expect(
      setKeyEnabledPayloadSchema.safeParse({ action: 'toggleWindow', enabled: false }).success,
    ).toBe(true);
    expect(setKeyEnabledPayloadSchema.safeParse({ action: 'nope', enabled: true }).success).toBe(
      false,
    );
    expect(
      setKeyEnabledPayloadSchema.safeParse({ action: 'toggleWindow', enabled: 1 }).success,
    ).toBe(false);
    expect(
      setKeyEnabledResultSchema.safeParse({
        ok: false,
        reason: 'unavailable',
        enabled: DEFAULT_KEY_ENABLED,
      }).success,
    ).toBe(true);
  });
});

describe('question navigation keys', () => {
  it('have in-app defaults that do not clash with any other default', () => {
    expect(DEFAULT_KEYMAP.previousQuestion).toBe('Control+Shift+Up');
    expect(DEFAULT_KEYMAP.nextQuestion).toBe('Control+Shift+Down');
    expect(DEFAULT_KEY_ENABLED.previousQuestion && DEFAULT_KEY_ENABLED.nextQuestion).toBe(true);
    const keys = Object.values(DEFAULT_KEYMAP);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
