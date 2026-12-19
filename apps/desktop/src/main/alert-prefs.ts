/**
 * Call alerts are opt-in (ADR-0029): everything that makes the app visible or active while it is
 * hidden is off until the user turns it on in Settings. Pure logic; no Electron here.
 */

export interface AlertPrefs {
  /** Show the Incoming call popup (and check for calls every few seconds while shown). */
  popup: boolean;
  /** Raise a desktop notification when a call arrives. Needs `popup`. */
  notifications: boolean;
  /** Keep checking for calls while the window is hidden. Needs `popup`. */
  hiddenCheck: boolean;
}

export const DEFAULT_ALERT_PREFS: AlertPrefs = {
  popup: false,
  notifications: false,
  hiddenCheck: false,
};

export const ALERT_IPC = { get: 'alerts:get', set: 'alerts:set' } as const;

/** Only a real `true` turns a switch on; the two dependent switches also need the popup switch. */
export function parseAlertPrefs(value: unknown): AlertPrefs {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ...DEFAULT_ALERT_PREFS };
  }
  const data = value as Record<string, unknown>;
  const popup = data['popup'] === true;
  return {
    popup,
    notifications: popup && data['notifications'] === true,
    hiddenCheck: popup && data['hiddenCheck'] === true,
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
