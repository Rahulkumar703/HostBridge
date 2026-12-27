import type { BrowserWindow } from 'electron';
import {
  FLOAT_IPC,
  floatCaptionsSchema,
  floatLiveSchema,
  floatPrefsUpdateSchema,
  noPayloadSchema,
} from '@hostbridge/shared';
import { handle } from '../ipc';
import type { Floats } from './floats';

/** Detached windows, from the app page. `handle()` checks the sender and the payload (SEC-02). */
export function registerFloatIpc(win: BrowserWindow, floats: Floats): void {
  handle(win, FLOAT_IPC.getPrefs, noPayloadSchema, () => floats.getPrefs());
  handle(win, FLOAT_IPC.setPrefs, floatPrefsUpdateSchema, (prefs) => floats.setPrefs(prefs));
  handle(win, FLOAT_IPC.setCaptions, floatCaptionsSchema, (rows) => floats.setCaptions(rows));
  handle(win, FLOAT_IPC.setLive, floatLiveSchema, (live) => floats.setLive(live));
}
