import {
  acceleratorFromKeyEvent,
  IN_APP_KEYMAP_ACTIONS,
  normalizeAccelerator,
  type InAppKeymapAction,
  type KeyEnabled,
  type Keymap,
} from '@hostbridge/shared';

/** The part of Electron's `before-input-event` input that is read here. */
export interface KeyInput {
  key: string;
  code: string;
  control: boolean;
  alt: boolean;
  shift: boolean;
}

/**
 * The in-app action this key press is mapped to and switched on, or null. Uses the same shared
 * matching as the app page, so a key works the same with the website in front.
 */
export function matchInAppKey(
  input: KeyInput,
  keymap: Keymap,
  enabled: KeyEnabled,
): InAppKeymapAction | null {
  const pressed = acceleratorFromKeyEvent({
    key: input.key,
    code: input.code,
    ctrlKey: input.control,
    altKey: input.alt,
    shiftKey: input.shift,
  });
  if (!pressed) return null;
  const match = IN_APP_KEYMAP_ACTIONS.find(
    (action) => enabled[action] && normalizeAccelerator(keymap[action]) === pressed,
  );
  return match ?? null;
}
