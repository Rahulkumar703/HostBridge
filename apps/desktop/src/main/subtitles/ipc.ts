import { app, ipcMain, utilityProcess, type BrowserWindow, type IpcMainEvent } from 'electron';
import { IPC, noPayloadSchema } from '@hostbridge/shared';
import { join } from 'node:path';
import { net } from 'electron';
import { createModelManager } from './model-manager';
import { createSubtitleService, type SubtitleService, type WorkerHandle } from './service';
import { handle } from '../ipc';
import { getDevUrl, isTrustedSender } from '../trust';
import type { Logger } from '../logger';

function trusted(win: BrowserWindow, event: IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  return isTrustedSender(
    {
      sameWebContents: event.sender === win.webContents,
      isMainFrame: frame !== null && frame === win.webContents.mainFrame,
      origin: frame ? frame.origin : null,
    },
    getDevUrl(app.isPackaged),
  );
}

function workerEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ['SystemRoot', 'windir', 'PATH', 'TEMP', 'TMP']) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}

/** Wires the subtitle service to IPC. The service is created here; nothing runs until start(). */
export function registerSubtitleIpc(win: BrowserWindow, log: Logger): SubtitleService {
  const service = createSubtitleService({
    models: createModelManager({
      dir: join(app.getPath('userData'), 'models', 'subtitles-en'),
      fetchFn: (url, init) => net.fetch(url, init),
    }),
    fork: () =>
      utilityProcess.fork(join(__dirname, 'subtitle-worker.js'), [], {
        serviceName: 'HostBridge subtitles',
        stdio: 'ignore',
        // Minimal environment: the worker needs only what Windows and the native loader need.
        env: workerEnv(),
      }) as unknown as WorkerHandle,
    onStatus: (status) => {
      if (!win.isDestroyed()) win.webContents.send(IPC.subtitlesStatus, status);
    },
    log: (message, data) => log.warn('subtitles', message, data),
  });

  // The preload sends one end of a MessageChannel here, before it calls start.
  ipcMain.on(IPC.subtitlesPort, (event) => {
    const [port] = event.ports;
    if (!trusted(win, event) || !port) {
      port?.close();
      return;
    }
    service.attachPort(port);
  });
  handle(win, IPC.subtitlesStart, noPayloadSchema, async () => {
    await service.start();
  });
  handle(win, IPC.subtitlesStop, noPayloadSchema, () => {
    service.stop();
  });
  handle(win, IPC.subtitlesGetStatus, noPayloadSchema, () => service.status());
  app.on('will-quit', () => service.stop());
  return service;
}
