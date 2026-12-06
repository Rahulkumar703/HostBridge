import {
  app,
  ipcMain,
  safeStorage,
  utilityProcess,
  type BrowserWindow,
  type IpcMainEvent,
} from 'electron';
import {
  IPC,
  noPayloadSchema,
  subtitleKeyAddSchema,
  subtitleKeyIdSchema,
  subtitleKeyMoveSchema,
  subtitleKeyRenameSchema,
  subtitleSetEngineSchema,
  subtitleModelIdSchema,
  subtitleUserTermsSchema,
} from '@hostbridge/shared';
import { join } from 'node:path';
import { net } from 'electron';
import { createModelManager } from './model-manager';
import { MODEL_DEFINITIONS } from './model-catalog';
import { createSubtitleService, type SubtitleService, type WorkerHandle } from './service';
import {
  loadSubtitleEngine,
  loadSubtitleModel,
  loadSubtitleTerms,
  saveSubtitleEngine,
  saveSubtitleModel,
  saveSubtitleTerms,
} from '../window-settings-store';
import { createKeyManager } from './key-store';
import { mintToken } from './cloud-token';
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

/** Folders of removed models: the zipformer (ADR-0016 amendment) and Parakeet 0.6B (ADR-0018). */
const LEGACY_DIRS = ['subtitles-en', 'subtitles-parakeet-0.6b'] as const;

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
  const keys = createKeyManager(join(app.getPath('userData'), 'subtitle-keys.bin'), safeStorage);
  const service = createSubtitleService({
    keys,
    mintToken: (secret) => mintToken(secret, (url, init) => net.fetch(url, init)),
    loadEngine: () => loadSubtitleEngine(settingsFile),
    saveEngine: (engine) => saveSubtitleEngine(settingsFile, engine),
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
    cleanupLegacy: async () => {
      for (const dir of LEGACY_DIRS) {
        await createModelManager({
          dir: join(app.getPath('userData'), 'models', dir),
          fetchFn: (url, init) => net.fetch(url, init),
          files: [],
          baseUrl: 'https://huggingface.co/',
          modelName: 'removed model',
          revision: '',
        }).remove();
      }
    },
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
  const cloudState = async () => ({ engine: await service.getEngine(), ...(await keys.state()) });
  const pushCloudState = (): void => {
    if (win.isDestroyed()) return;
    void cloudState().then((state) => {
      if (!win.isDestroyed()) win.webContents.send(IPC.subtitlesCloudState, state);
    });
  };
  keys.onChange(pushCloudState);
  handle(win, IPC.subtitlesGetCloudState, noPayloadSchema, () => cloudState());
  handle(win, IPC.subtitlesSetEngine, subtitleSetEngineSchema, async ({ engine, confirmed }) => {
    await service.setEngine(engine, confirmed);
    pushCloudState();
  });
  handle(win, IPC.subtitlesAddKey, subtitleKeyAddSchema, ({ label, key }) => keys.add(label, key));
  handle(win, IPC.subtitlesRenameKey, subtitleKeyRenameSchema, ({ id, label }) =>
    keys.rename(id, label),
  );
  handle(win, IPC.subtitlesRemoveKey, subtitleKeyIdSchema, async (id) => {
    await keys.remove(id);
    // Removing the last key switches back to the local engine: cloud needs a key.
    if ((await keys.state()).keys.length === 0 && (await service.getEngine()) === 'cloud') {
      await service.setEngine('local', false);
      pushCloudState();
    }
  });
  handle(win, IPC.subtitlesMoveKey, subtitleKeyMoveSchema, ({ id, direction }) =>
    keys.move(id, direction),
  );
  handle(win, IPC.subtitlesRecheckKeys, noPayloadSchema, () => keys.recheck());
  app.on('will-quit', () => {
    service.stop();
    void keys.flush();
  });
  return service;
}
