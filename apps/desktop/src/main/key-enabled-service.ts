import {
  isGlobalAction,
  type KeyEnabled,
  type KeymapAction,
  type SetKeyEnabledResult,
} from '@hostbridge/shared';

export interface KeyEnabledService {
  get(): KeyEnabled;
  set(action: KeymapAction, enabled: boolean): Promise<SetKeyEnabledResult>;
}

/**
 * Owns the per-mapping on/off switches. Global mappings go through `applyGlobal` (registers or frees
 * the key; false if another app owns it). In-app mappings are only stored; the page honours them.
 */
export function createKeyEnabledService(
  initial: KeyEnabled,
  deps: {
    applyGlobal(action: KeymapAction, enabled: boolean): boolean;
    persist(enabled: KeyEnabled): Promise<void>;
    /** Called after a mapping was switched off, for follow-up (click-through off, window shown). */
    onChanged?(action: KeymapAction, enabled: boolean): void;
  },
): KeyEnabledService {
  let state: KeyEnabled = { ...initial };
  return {
    get: () => ({ ...state }),
    async set(action, enabled) {
      if (state[action] === enabled) return { ok: true, enabled: { ...state } };
      if (isGlobalAction(action) && !deps.applyGlobal(action, enabled)) {
        return { ok: false, reason: 'unavailable', enabled: { ...state } };
      }
      const updated: KeyEnabled = { ...state, [action]: enabled };
      try {
        await deps.persist(updated);
      } catch {
        if (isGlobalAction(action)) deps.applyGlobal(action, state[action]);
        return { ok: false, reason: 'unavailable', enabled: { ...state } };
      }
      state = updated;
      deps.onChanged?.(action, enabled);
      return { ok: true, enabled: { ...state } };
    },
  };
}
