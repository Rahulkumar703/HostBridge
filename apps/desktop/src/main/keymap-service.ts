import {
  DEFAULT_KEYMAP,
  isValidAccelerator,
  KEYMAP_ACTIONS,
  normalizeAccelerator,
  type Keymap,
  type KeymapAction,
  type SetShortcutResult,
} from '@hostbridge/shared';

export interface KeymapService {
  get(): Keymap;
  set(action: KeymapAction, accelerator: string | null): Promise<SetShortcutResult>;
}

/**
 * Owns the current key map. Only toggleWindow is a global key: it goes through `rebindToggle`
 * (which restores the old key on failure). The other actions are in-app keys that the renderer
 * handles; they are only stored here.
 */
export function createKeymapService(
  initial: Keymap,
  deps: {
    rebindToggle(accelerator: string): boolean;
    persist(keymap: Keymap): Promise<void>;
  },
): KeymapService {
  let keymap: Keymap = { ...initial };
  return {
    get: () => ({ ...keymap }),
    async set(action, accelerator) {
      const next =
        accelerator === null ? DEFAULT_KEYMAP[action] : normalizeAccelerator(accelerator);
      if (accelerator !== null && !isValidAccelerator(accelerator)) {
        return { ok: false, reason: 'invalid' };
      }
      if (KEYMAP_ACTIONS.some((a) => a !== action && keymap[a] === next)) {
        return { ok: false, reason: 'duplicate' };
      }
      if (next === keymap[action]) return { ok: true, keymap: { ...keymap } };
      if (action === 'toggleWindow' && !deps.rebindToggle(next)) {
        return { ok: false, reason: 'unavailable' };
      }
      const updated: Keymap = { ...keymap, [action]: next };
      try {
        await deps.persist(updated);
      } catch {
        if (action === 'toggleWindow') deps.rebindToggle(keymap[action]);
        return { ok: false, reason: 'unavailable' };
      }
      keymap = updated;
      return { ok: true, keymap: { ...keymap } };
    },
  };
}
