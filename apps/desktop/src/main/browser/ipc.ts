import type { BrowserWindow } from 'electron';
import {
  BROWSER_IPC,
  browserAddressSchema,
  browserBoundsSchema,
  browserCommandSchema,
  browserPrefsUpdateSchema,
  FLOAT_BROWSER_IPC,
  type FloatIndicators,
  captionViewSchema,
  noPayloadSchema,
} from '@hostbridge/shared';
import { handle } from '../ipc';
import type { BrowserController } from './controller';

/** The browser's own window (ADR-0039): only what its bar needs, and only for that window's page. */
export function registerFloatBrowserIpc(
  float: BrowserWindow,
  browser: BrowserController,
  attach: () => void,
  indicators: () => FloatIndicators,
): void {
  const { ipc } = float.webContents;
  handle(float, BROWSER_IPC.getState, noPayloadSchema, () => browser.getState(), ipc);
  handle(float, BROWSER_IPC.navigate, browserAddressSchema, (a) => browser.navigate(a), ipc);
  handle(float, BROWSER_IPC.command, browserCommandSchema, (c) => browser.command(c), ipc);
  handle(
    float,
    BROWSER_IPC.setBounds,
    browserBoundsSchema,
    (b) => browser.setBounds(b, float),
    ipc,
  );
  handle(float, FLOAT_BROWSER_IPC.getIndicators, noPayloadSchema, indicators, ipc);
  // The window goes away with these: answer its page first.
  handle(float, BROWSER_IPC.close, noPayloadSchema, () => void setImmediate(browser.close), ipc);
  handle(float, FLOAT_BROWSER_IPC.attach, noPayloadSchema, () => void setImmediate(attach), ipc);
}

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
  handle(win, BROWSER_IPC.setCaptions, captionViewSchema, (captions) =>
    browser.setCaptions(captions),
  );
}
