import type { BrowserWindow } from 'electron';
import {
  BROWSER_IPC,
  browserAddressSchema,
  browserBoundsSchema,
  browserCommandSchema,
  browserPrefsUpdateSchema,
  captionViewSchema,
  noPayloadSchema,
  ownVoiceSourceSchema,
} from '@hostbridge/shared';
import { handle } from '../ipc';
import type { BrowserController } from './controller';

/** Browser mode channels. `handle()` checks the sender and the payload (SEC-02). */
export function registerBrowserIpc(win: BrowserWindow, browser: BrowserController): void {
  handle(win, BROWSER_IPC.open, noPayloadSchema, () => browser.open());
  handle(win, BROWSER_IPC.close, noPayloadSchema, () => browser.close());
  handle(win, BROWSER_IPC.setBounds, browserBoundsSchema, (bounds) => browser.setBounds(bounds));
  handle(win, BROWSER_IPC.navigate, browserAddressSchema, (address) => browser.navigate(address));
  handle(win, BROWSER_IPC.command, browserCommandSchema, (command) => browser.command(command));
  handle(win, BROWSER_IPC.getState, noPayloadSchema, () => browser.getState());
  handle(win, BROWSER_IPC.getPrefs, noPayloadSchema, () => browser.getPrefs());
  handle(win, BROWSER_IPC.setPrefs, browserPrefsUpdateSchema, (prefs) => browser.setPrefs(prefs));
  handle(win, BROWSER_IPC.clearData, noPayloadSchema, () => browser.clearData());
  handle(win, BROWSER_IPC.setOwnVoice, ownVoiceSourceSchema, (id) => browser.setOwnVoice(id));
  handle(win, BROWSER_IPC.setCaptions, captionViewSchema, (captions) =>
    browser.setCaptions(captions),
  );
}
