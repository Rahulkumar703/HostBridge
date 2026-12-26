import { useSyncExternalStore } from 'react';
import { DEFAULT_ALERT_PREFS, type HostBridgeApi } from '@hostbridge/shared';

/**
 * Call alerts (ADR-0029). The incoming-call popup starts ON (amendment, 2026-12-21); desktop
 * notifications and checking while the window is hidden and app sounds start OFF until turned on
 * in Settings.
 */
export interface AlertPrefs {
  /** Incoming call popup (also the 3 s check for calls while the window is shown). */
  popup: boolean;
  /** Desktop notification when a call arrives. Needs `popup`. */
  notifications: boolean;
  /** Keep checking for calls while the window is hidden. Needs `popup`. */
  hiddenCheck: boolean;
  /** The app's own sounds: calls that ring, connection lost or back. */
  sounds: boolean;
}

export const ALERT_DEFAULTS: AlertPrefs = { ...DEFAULT_ALERT_PREFS };

/**
 * `getAlertPrefs` / `setAlertPrefs` are declared by HostBridgeApi (packages/shared) and implemented
 * in preload and main (saved in the settings file). They are still read defensively because a test
 * or a stripped-down bridge may not provide them; then the switches work for this run only.
 */
type AlertsBridge = Partial<Pick<HostBridgeApi, 'getAlertPrefs' | 'setAlertPrefs'>>;

const bridge = (): AlertsBridge | undefined => (window as { hostbridge?: AlertsBridge }).hostbridge;

/** Only real booleans count (a missing popup value means the default); the dependent switches need the popup. */
export function normalizeAlerts(value: unknown): AlertPrefs {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const popup = typeof v['popup'] === 'boolean' ? v['popup'] : ALERT_DEFAULTS.popup;
  return {
    popup,
    notifications: popup && v['notifications'] === true,
    hiddenCheck: popup && v['hiddenCheck'] === true,
    sounds: v['sounds'] === true,
  };
}

let current: AlertPrefs = ALERT_DEFAULTS;
let loaded = false;
const listeners = new Set<() => void>();

function publish(next: AlertPrefs): void {
  const same =
    next.popup === current.popup &&
    next.notifications === current.notifications &&
    next.hiddenCheck === current.hiddenCheck &&
    next.sounds === current.sounds;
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
  current = ALERT_DEFAULTS;
  loaded = false;
  listeners.clear();
}

/** The current switches; the defaults until the saved choice is read. */
export function useAlerts(): AlertPrefs {
  return useSyncExternalStore(subscribeAlerts, getAlerts);
}
