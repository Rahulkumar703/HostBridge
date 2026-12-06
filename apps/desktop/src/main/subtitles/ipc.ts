import { app, ipcMain, utilityProcess, type BrowserWindow, type IpcMainEvent } from 'electron';
import {
  IPC,
  noPayloadSchema,
  subtitleModelIdSchema,
  subtitleUserTermsSchema,
} from '@hostbridge/shared';
import { join } from 'node:path';
import { net } from 'electron';
import { createModelManager } from './model-manager';
import { MODEL_DEFINITIONS } from './model-catalog';
import { createSubtitleService, type SubtitleService, type WorkerHandle } from './service';
import {
  loadSubtitleModel,
  loadSubtitleTerms,
  saveSubtitleModel,
  saveSubtitleTerms,
} from '../window-settings-store';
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

/** Folder of the removed zipformer model (ADR-0016 amendment). */
const LEGACY_STREAMING_DIR = 'subtitles-en';

function workerEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ['SystemRoot', 'windir', 'PATH', 'TEMP', 'TMP']) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}

/** Wires the subtitle service to IPC. The service is created here; nothing runs until start(). */
export function registerSubtitleIpc(
  win: BrowserWindow,
  log: Logger,
  settingsFile: string,
): SubtitleService {
  const service = createSubtitleService({
    models: Object.values(MODEL_DEFINITIONS).map((d) => ({
      id: d.id,
      label: d.label,
      description: d.description,
      approxExtraMemoryMb: d.approxExtraMemoryMb,
      numThreads: d.numThreads,
      names: d.names,
      manager: createModelManager({
        dir: join(app.getPath('userData'), 'models', d.dirName),
        fetchFn: (url, init) => net.fetch(url, init),
        files: d.files,
        baseUrl: d.baseUrl,
        modelName: d.modelName,
        revision: d.revision,
      }),
    })),
    loadSelected: () => loadSubtitleModel(settingsFile),
    saveSelected: (id) => saveSubtitleModel(settingsFile, id),
    loadTerms: () => loadSubtitleTerms(settingsFile),
    saveTerms: (terms) => saveSubtitleTerms(settingsFile, terms),
    // The removed streaming model's folder (fixed name under our own models folder).
    cleanupLegacy: () =>
      createModelManager({
        dir: join(app.getPath('userData'), 'models', LEGACY_STREAMING_DIR),
        fetchFn: (url, init) => net.fetch(url, init),
        files: [],
        baseUrl: 'https://huggingface.co/',
        modelName: 'removed model',
        revision: '',
      }).remove(),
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
    onModelInfo: (info) => {
      if (!win.isDestroyed()) win.webContents.send(IPC.subtitlesModelInfo, info);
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
  handle(win, IPC.subtitlesListModels, noPayloadSchema, () => service.listModels());
  handle(win, IPC.subtitlesSelectModel, subtitleModelIdSchema, async (id) => {
    await service.selectModel(id);
  });
  handle(win, IPC.subtitlesDownloadModel, subtitleModelIdSchema, async (id) => {
    await service.downloadModel(id);
  });
  handle(win, IPC.subtitlesCancelDownload, noPayloadSchema, () => {
    service.cancelDownload();
  });
  handle(win, IPC.subtitlesRemoveModel, subtitleModelIdSchema, async (id) => {
    await service.removeModel(id);
  });
  handle(win, IPC.subtitlesGetTerms, noPayloadSchema, () => service.getTerms());
  handle(win, IPC.subtitlesSetTerms, subtitleUserTermsSchema, async (terms) => {
    await service.setTerms(terms);
  });
  app.on('will-quit', () => service.stop());
  return service;
}
