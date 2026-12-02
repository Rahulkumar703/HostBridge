import { app, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { APP_NAME, IPC, noPayloadSchema, type Schema } from '@hostbridge/shared';
import type { RuntimeConfig } from './config';
import { getDevUrl, isTrustedSender } from './trust';

/**
 * Registers one IPC channel. Every call is checked: the sender must be the main frame of the
 * app window with a trusted origin, and the payload must pass its schema (SEC-02).
 */
function handle<I, O>(
  win: BrowserWindow,
  channel: string,
  inputSchema: Schema<I>,
  fn: (input: I) => O | Promise<O>,
): void {
  ipcMain.handle(channel, async (event: IpcMainInvokeEvent, payload: unknown) => {
    const frame = event.senderFrame;
    const trusted = isTrustedSender(
      {
        sameWebContents: event.sender === win.webContents,
        isMainFrame: frame !== null && frame === win.webContents.mainFrame,
        origin: frame ? frame.origin : null,
      },
      getDevUrl(app.isPackaged),
    );
    if (!trusted) throw new Error('Untrusted IPC sender');
    return fn(inputSchema.parse(payload));
  });
}

export function registerIpcHandlers(win: BrowserWindow, config: RuntimeConfig): void {
  handle(win, IPC.getAppInfo, noPayloadSchema, () => ({
    name: APP_NAME,
    version: app.getVersion(),
    platform: process.platform,
    contentProtection: win.isContentProtected(),
  }));

  handle(win, IPC.getConfig, noPayloadSchema, () => ({
    apiUrl: config.apiUrl,
    livekitUrl: config.livekitUrl,
  }));
}
