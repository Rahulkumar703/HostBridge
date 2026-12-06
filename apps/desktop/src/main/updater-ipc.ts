import type { BrowserWindow } from 'electron';
import { IPC, noPayloadSchema } from '@hostbridge/shared';
import { handle } from './ipc';
import type { Updater } from './updater';

/** The page's four calls to the updater. None of them carries an address or a file name. */
export function registerUpdateIpc(win: BrowserWindow, updater: Updater): void {
  handle(win, IPC.updatesGetStatus, noPayloadSchema, () => updater.status());
  handle(win, IPC.updatesCheck, noPayloadSchema, () => updater.check());
  handle(win, IPC.updatesDownload, noPayloadSchema, () => updater.download());
  handle(win, IPC.updatesInstall, noPayloadSchema, () => updater.install());
}
