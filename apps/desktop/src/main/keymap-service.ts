import {
  DEFAULT_KEYMAP,
  isGlobalAction,
  isValidAccelerator,
  KEYMAP_ACTIONS,
  type GlobalKeymapAction,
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
 * Owns the current key map. The window keys (hide/show, move, resize) are global: they go through
 * `rebindGlobal` (which restores the old key on failure). The other actions are in-app keys that
 * the renderer handles; they are only stored here.
 */
export function createKeymapService(
  initial: Keymap,
  deps: {
    rebindGlobal(action: GlobalKeymapAction, accelerator: string): boolean;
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
      if (isGlobalAction(action) && !deps.rebindGlobal(action, next)) {
        return { ok: false, reason: 'unavailable' };
      }
      const updated: Keymap = { ...keymap, [action]: next };
      try {
        await deps.persist(updated);
      } catch {
        if (isGlobalAction(action)) deps.rebindGlobal(action, keymap[action]);
        return { ok: false, reason: 'unavailable' };
      }
      keymap = updated;
      return { ok: true, keymap: { ...keymap } };
    },
  };
}
