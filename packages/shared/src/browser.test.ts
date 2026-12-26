import { describe, expect, it } from 'vitest';
import {
  browserAddressSchema,
  browserBoundsSchema,
  browserCommandSchema,
  browserPrefsUpdateSchema,
  browserShortcutSchema,
  browserStateSchema,
  captionViewSchema,
  CLOSED_BROWSER_STATE,
  IN_APP_KEYMAP_ACTIONS,
  ownVoiceSourceSchema,
} from './browser';
import { GLOBAL_KEYMAP_ACTIONS } from './keymap';

describe('browser contract', () => {
  it('accepts whole, non-negative bounds or null only', () => {
    expect(browserBoundsSchema.parse(null)).toBeNull();
    expect(browserBoundsSchema.safeParse({ x: 0, y: 36, width: 500, height: 400 }).success).toBe(
      true,
    );
    for (const bad of [
      { x: -1, y: 0, width: 1, height: 1 },
      { x: 0.5, y: 0, width: 1, height: 1 },
      { x: 0, y: 0, width: 20_001, height: 1 },
      { x: 0, y: 0, width: 1 },
      { x: 0, y: 0, width: 1, height: 1, extra: 1 },
      undefined,
    ]) {
      expect(browserBoundsSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('limits addresses, commands and preferences', () => {
    expect(browserAddressSchema.parse('  a.com ')).toBe('a.com');
    expect(browserAddressSchema.safeParse('   ').success).toBe(false);
    expect(browserAddressSchema.safeParse('a'.repeat(2049)).success).toBe(false);
    expect(browserCommandSchema.safeParse('devtools').success).toBe(false);
    expect(browserPrefsUpdateSchema.safeParse({ keepLoaded: true }).success).toBe(true);
    expect(browserPrefsUpdateSchema.safeParse({ keepLoaded: true, x: 1 }).success).toBe(false);
  });

  it('knows the paste settings and takes only a microphone as the own voice', () => {
    expect(browserPrefsUpdateSchema.safeParse({ pasteMode: 'send' }).success).toBe(true);
    expect(browserPrefsUpdateSchema.safeParse({ pasteMode: 'paste' }).success).toBe(false);
    for (const ok of ['mic:abc', null]) {
      expect(ownVoiceSourceSchema.safeParse(ok).success).toBe(true);
    }
    for (const bad of ['share:computer', 'abc', `mic:${'a'.repeat(64)}`, undefined]) {
      expect(ownVoiceSourceSchema.safeParse(bad).success).toBe(false);
    }
    const state = { ...CLOSED_BROWSER_STATE, pasteStatus: 'sending' };
    expect(browserStateSchema.safeParse(state).success).toBe(false);
  });

  it('limits what can be drawn as captions', () => {
    const row = { name: 'Ada', tone: 1, text: 'hello' };
    const view = { rect: { x: 0, y: 0, width: 10, height: 10 }, compact: false, rows: [row] };
    expect(captionViewSchema.safeParse(null).success).toBe(true);
    expect(captionViewSchema.safeParse(view).success).toBe(true);
    for (const bad of [
      { ...view, rect: null },
      { ...view, rows: [] },
      { ...view, rows: [row, row, row, row] },
      { ...view, rows: [{ ...row, tone: 8 }] },
      { ...view, rows: [{ ...row, text: 'a'.repeat(1001) }] },
      { ...view, html: '<b>' },
    ]) {
      expect(captionViewSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('keeps state strings short', () => {
    expect(browserStateSchema.safeParse(CLOSED_BROWSER_STATE).success).toBe(true);
    const long = { ...CLOSED_BROWSER_STATE, title: 'a'.repeat(301) };
    expect(browserStateSchema.safeParse(long).success).toBe(false);
  });

  it('only ever names in-app actions as shortcuts', () => {
    for (const action of IN_APP_KEYMAP_ACTIONS) {
      expect(browserShortcutSchema.safeParse(action).success).toBe(true);
    }
    for (const action of GLOBAL_KEYMAP_ACTIONS) {
      expect(browserShortcutSchema.safeParse(action).success).toBe(false);
    }
  });
});
