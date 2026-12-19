import { useSyncExternalStore } from 'react';

/**
 * Call alerts are opt-in (ADR-0029). Everything here starts OFF; nothing that shows a popup, raises a
 * notification or checks while the window is hidden runs until the person turns it on in Settings.
 */
export interface AlertPrefs {
  /** Incoming call popup (also the 3 s check for calls while the window is shown). */
  popup: boolean;
  /** Desktop notification when a call arrives. Needs `popup`. */
  notifications: boolean;
  /** Keep checking for calls while the window is hidden. Needs `popup`. */
  hiddenCheck: boolean;
}

export const ALERTS_OFF: AlertPrefs = { popup: false, notifications: false, hiddenCheck: false };

/**
 * `getAlertPrefs` / `setAlertPrefs` on the preload bridge. They are not in HostBridgeApi yet (it lives
 * in packages/shared), so they are read as optional: when missing, the switches work for this run
 * only and desktop notifications stay denied by main.
 */
interface AlertsBridge {
  getAlertPrefs?(): Promise<AlertPrefs>;
  setAlertPrefs?(prefs: AlertPrefs): Promise<AlertPrefs>;
}

const bridge = (): AlertsBridge | undefined => (window as { hostbridge?: AlertsBridge }).hostbridge;

/** Only real booleans count; the two dependent switches need the popup switch. */
export function normalizeAlerts(value: unknown): AlertPrefs {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const popup = v['popup'] === true;
  return {
    popup,
    notifications: popup && v['notifications'] === true,
    hiddenCheck: popup && v['hiddenCheck'] === true,
  };
}

let current: AlertPrefs = ALERTS_OFF;
let loaded = false;
const listeners = new Set<() => void>();

function publish(next: AlertPrefs): void {
  const same =
    next.popup === current.popup &&
    next.notifications === current.notifications &&
    next.hiddenCheck === current.hiddenCheck;
  if (same) return;
  current = next;
  for (const listener of [...listeners]) listener();
}

export const getAlerts = (): AlertPrefs => current;

export function subscribeAlerts(listener: () => void): () => void {
  listeners.add(listener);
  if (!loaded) {
    loaded = true;
    void bridge()
      ?.getAlertPrefs?.()
      .then((saved) => publish(normalizeAlerts(saved)))
      .catch(() => undefined);
  }
  return () => {
    listeners.delete(listener);
  };
}

/** Changes switches; takes effect at once, then is saved by the main process (which owns the permission). */
export function setAlerts(patch: Partial<AlertPrefs>): void {
  const next = normalizeAlerts({ ...current, ...patch });
  publish(next);
  void bridge()
    ?.setAlertPrefs?.(next)
    .then((saved) => publish(normalizeAlerts(saved)))
    .catch(() => undefined);
}

/** Test helper: forget what was loaded. */
export function resetAlertsForTests(): void {
  current = ALERTS_OFF;
  loaded = false;
  listeners.clear();
}

/** The current switches; all off until the saved choice is read. */
export function useAlerts(): AlertPrefs {
  return useSyncExternalStore(subscribeAlerts, getAlerts);
}
