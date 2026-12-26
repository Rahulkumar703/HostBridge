import { DEFAULT_ALERT_PREFS as SHARED_DEFAULT_ALERT_PREFS } from '@hostbridge/shared';

/**
 * Call alerts (ADR-0029): the incoming-call popup is on by default (user request, 2026-12-21);
 * notifications and checking while hidden stay off until turned on in Settings. Pure logic.
 */

export interface AlertPrefs {
  /** Show the Incoming call popup (and check for calls every few seconds while shown). */
  popup: boolean;
  /** Raise a desktop notification when a call arrives. Needs `popup`. */
  notifications: boolean;
  /** Keep checking for calls while the window is hidden. Needs `popup`. */
  hiddenCheck: boolean;
  /** The app's own sounds (a call that rings, connection lost or back). Does not need `popup`. */
  sounds: boolean;
}

/** Never saved: the popup is on (ADR-0029 amendment), notifications and hidden check off. */
export const DEFAULT_ALERT_PREFS: AlertPrefs = { ...SHARED_DEFAULT_ALERT_PREFS };

export const ALERT_IPC = { get: 'alerts:get', set: 'alerts:set' } as const;

/**
 * Nothing saved (missing or not an object) gives the defaults. A saved object keeps its own values:
 * a saved `popup: false` stays off. The two dependent switches only count with the popup on.
 */
export function parseAlertPrefs(value: unknown): AlertPrefs {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ...DEFAULT_ALERT_PREFS };
  }
  const data = value as Record<string, unknown>;
  const popup = typeof data['popup'] === 'boolean' ? data['popup'] : DEFAULT_ALERT_PREFS.popup;
  return {
    popup,
    notifications: popup && data['notifications'] === true,
    hiddenCheck: popup && data['hiddenCheck'] === true,
    sounds: data['sounds'] === true,
  };
}

/** IPC payload schema: anything that is not an object is refused (not silently turned into "off"). */
export const alertPrefsPayload = {
  parse(value: unknown): AlertPrefs {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error('Invalid alert settings');
    }
    return parseAlertPrefs(value);
  },
};

export const noAlertPayload = { parse: (): undefined => undefined };

export interface AlertPrefsService {
  get(): AlertPrefs;
  set(next: AlertPrefs): AlertPrefs;
  /** True only while the user has turned desktop notifications on (read by the permission handler). */
  notificationsAllowed(): boolean;
}

export function createAlertPrefsService(
  initial: AlertPrefs,
  persist: (prefs: AlertPrefs) => void,
): AlertPrefsService {
  let current = parseAlertPrefs(initial);
  return {
    get: () => ({ ...current }),
    set(next) {
      current = parseAlertPrefs(next);
      persist({ ...current });
      return { ...current };
    },
    notificationsAllowed: () => current.popup && current.notifications,
  };
}
