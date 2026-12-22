import type { BrowserWindow } from 'electron';
import {
  ALERT_IPC,
  alertPrefsPayload,
  noAlertPayload,
  type AlertPrefs,
  type AlertPrefsService,
} from './alert-prefs';
import { handle } from './ipc';

/** Two channels (read, write), both through handle(): sender and payload are checked (ADR-0029). */
export function registerAlertIpc(win: BrowserWindow, alerts: AlertPrefsService): void {
  handle(win, ALERT_IPC.get, noAlertPayload, (): AlertPrefs => alerts.get());
  handle(win, ALERT_IPC.set, alertPrefsPayload, (next): AlertPrefs => alerts.set(next));
}
