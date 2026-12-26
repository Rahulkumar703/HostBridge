import { describe, expect, it } from 'vitest';
import { DEFAULT_KEY_ENABLED, DEFAULT_KEYMAP } from '@hostbridge/shared';
import { matchInAppKey, type KeyInput } from './keys';

const press = (code: string, mods: Partial<KeyInput> = {}): KeyInput => ({
  key: '',
  code,
  control: true,
  alt: false,
  shift: false,
  ...mods,
});
const match = (input: KeyInput, keymap = DEFAULT_KEYMAP, enabled = DEFAULT_KEY_ENABLED) =>
  matchInAppKey(input, { ...keymap }, { ...enabled });

describe('matchInAppKey', () => {
  it('names the mapped in-app action', () => {
    expect(match(press('KeyD'))).toBe('toggleMicrophone');
    expect(match(press('KeyS', { shift: true }))).toBe('toggleSubtitles');
  });

  it('ignores typing, other shortcuts and window keys', () => {
    expect(match(press('KeyD', { control: false }))).toBeNull();
    expect(match(press('KeyC'))).toBeNull();
    expect(match(press('Backslash'))).toBeNull(); // the hide/show key is global
    expect(match(press('KeyC', { alt: true }))).toBeNull();
  });

  it('follows the current key map and the switches', () => {
    const keymap = { ...DEFAULT_KEYMAP, toggleMicrophone: 'Alt+Control+M' };
    expect(match(press('KeyM', { alt: true }), keymap)).toBe('toggleMicrophone');
    expect(match(press('KeyD'), keymap)).toBeNull();
    const enabled = { ...DEFAULT_KEY_ENABLED, toggleMicrophone: false };
    expect(match(press('KeyD'), DEFAULT_KEYMAP, enabled)).toBeNull();
  });
});
