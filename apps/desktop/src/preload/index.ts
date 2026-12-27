import { contextBridge, ipcRenderer } from 'electron';
import {
  alertPrefsSchema,
  appConfigSchema,
  appInfoSchema,
  BROWSER_IPC,
  browserAddressSchema,
  browserBoundsSchema,
  browserCommandSchema,
  browserNavigateResultSchema,
  browserPrefsSchema,
  browserPrefsUpdateSchema,
  browserShortcutSchema,
  browserStateSchema,
  FLOAT_IPC,
  floatCaptionsSchema,
  floatLiveSchema,
  floatPrefsSchema,
  floatPrefsUpdateSchema,
  captionDragSchema,
  captionViewSchema,
  checkServerAddressPayloadSchema,
  checkServerAddressResultSchema,
  environmentSelectionSchema,
  environmentStateSchema,
  addServerPayloadSchema,
  checkServerPayloadSchema,
  removeServerPayloadSchema,
  serverListResultSchema,
  setEnvironmentSelectionResultSchema,
  captureSourceIdSchema,
  contentProtectionPayloadSchema,
  opacityPayloadSchema,
  clickThroughPayloadSchema,
  joinLinkCodeSchema,
  windowControlSchema,
  windowStateSchema,
  alwaysOnTopPayloadSchema,
  windowVisibilitySchema,
  pendingLinkResultSchema,
  copySubtitleTextSchema,
  HISTORY_IPC,
  historyAppendSchema,
  historyCopyResultSchema,
  historyEntriesResultSchema,
  historyExportResultSchema,
  historyPruneSchema,
  historyRoomSchema,
  historySessionsResultSchema,
  historySummarySchema,
  subtitlePrefsSchema,
  copyTextSchema,
  externalLinkIdSchema,
  captureSourcesResultSchema,
  selectCaptureSourceResultSchema,
  armComputerSoundResultSchema,
  IPC,
  logEntrySchema,
  openLogsResultSchema,
  keymapSchema,
  keyEnabledSchema,
  setKeyEnabledPayloadSchema,
  setKeyEnabledResultSchema,
  setShortcutPayloadSchema,
  setShortcutResultSchema,
  refreshSessionResultSchema,
  loginPayloadSchema,
  registerPayloadSchema,
  signInResultSchema,
  subtitleStatusSchema,
  updateStatusSchema,
  type UpdateStatus,
  subtitleModelIdSchema,
  subtitleCloudStateSchema,
  subtitleKeyAddSchema,
  subtitleKeyIdSchema,
  subtitleKeyMoveSchema,
  subtitleKeyRenameSchema,
  subtitleSetEngineSchema,
  subtitleModelsStateSchema,
  subtitleTextSchema,
  subtitleListeningSchema,
  subtitlePcmMessageSchema,
  type HostBridgeApi,
  type SubtitleStatus,
  type SubtitleText,
  type SubtitleListening,
} from '@hostbridge/shared';

// The audio port to the subtitle engine lives here and never reaches the page (ADR-0016).
// (The preload runs with the browser's MessageChannel; the Node-only typings here do not know it.)
interface WebPort {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(message: unknown): void;
  close(): void;
}
let subtitlePort: WebPort | null = null;
const textListeners = new Set<(text: SubtitleText) => void>();
const listeningListeners = new Set<(event: SubtitleListening) => void>();

function closeSubtitlePort(): void {
  subtitlePort?.close();
  subtitlePort = null;
}

const updates: HostBridgeApi['updates'] = {
  getStatus: async () => updateStatusSchema.parse(await ipcRenderer.invoke(IPC.updatesGetStatus)),
  check: async () => updateStatusSchema.parse(await ipcRenderer.invoke(IPC.updatesCheck)),
  download: async () => updateStatusSchema.parse(await ipcRenderer.invoke(IPC.updatesDownload)),
  install: async () => {
    await ipcRenderer.invoke(IPC.updatesInstall);
  },
  onStatus: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = updateStatusSchema.safeParse(payload);
      if (parsed.success) listener(parsed.data as UpdateStatus);
    };
    ipcRenderer.on(IPC.updatesStatus, handler);
    return () => {
      ipcRenderer.removeListener(IPC.updatesStatus, handler);
    };
  },
};

const subtitles: HostBridgeApi['subtitles'] = {
  start: async () => {
    closeSubtitlePort();
    const { port1, port2 } = new MessageChannel() as unknown as { port1: WebPort; port2: never };
    port1.onmessage = (event): void => {
      const parsed = subtitleTextSchema.safeParse(event.data);
      if (parsed.success) {
        for (const listener of textListeners) listener(parsed.data);
        return;
      }
      const speech = subtitleListeningSchema.safeParse(event.data);
      if (speech.success) for (const listener of listeningListeners) listener(speech.data);
    };
    subtitlePort = port1;
    ipcRenderer.postMessage(IPC.subtitlesPort, null, [port2]);
    await ipcRenderer.invoke(IPC.subtitlesStart);
  },
  stop: async () => {
    closeSubtitlePort();
    await ipcRenderer.invoke(IPC.subtitlesStop);
  },
  getStatus: async () =>
    subtitleStatusSchema.parse(await ipcRenderer.invoke(IPC.subtitlesGetStatus)),
  onStatus: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = subtitleStatusSchema.safeParse(payload);
      if (!parsed.success) return;
      if (parsed.data.state === 'off' || parsed.data.state === 'error') closeSubtitlePort();
      listener(parsed.data as SubtitleStatus);
    };
    ipcRenderer.on(IPC.subtitlesStatus, handler);
    return () => {
      ipcRenderer.removeListener(IPC.subtitlesStatus, handler);
    };
  },
  pushPcm: (sourceId, pcm) => {
    if (!subtitlePort) return;
    const message = subtitlePcmMessageSchema.safeParse({ sourceId, pcm });
    if (message.success)
      subtitlePort.postMessage({ sourceId: message.data.sourceId, pcm: message.data.pcm });
  },
  onText: (listener) => {
    textListeners.add(listener);
    return () => {
      textListeners.delete(listener);
    };
  },
  onListening: (listener) => {
    listeningListeners.add(listener);
    return () => {
      listeningListeners.delete(listener);
    };
  },
  listModels: async () =>
    subtitleModelsStateSchema.parse(await ipcRenderer.invoke(IPC.subtitlesListModels)),
  selectModel: async (id) => {
    await ipcRenderer.invoke(IPC.subtitlesSelectModel, subtitleModelIdSchema.parse(id));
  },
  downloadModel: async (id) => {
    await ipcRenderer.invoke(IPC.subtitlesDownloadModel, subtitleModelIdSchema.parse(id));
  },
  cancelDownload: async () => {
    await ipcRenderer.invoke(IPC.subtitlesCancelDownload);
  },
  removeModel: async (id) => {
    await ipcRenderer.invoke(IPC.subtitlesRemoveModel, subtitleModelIdSchema.parse(id));
  },
  onModelInfo: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = subtitleModelsStateSchema.safeParse(payload);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(IPC.subtitlesModelInfo, handler);
    return () => {
      ipcRenderer.removeListener(IPC.subtitlesModelInfo, handler);
    };
  },
  getCloudState: async () =>
    subtitleCloudStateSchema.parse(await ipcRenderer.invoke(IPC.subtitlesGetCloudState)),
  setEngine: async (engine, confirmed) => {
    await ipcRenderer.invoke(
      IPC.subtitlesSetEngine,
      subtitleSetEngineSchema.parse({ engine, confirmed }),
    );
  },
  addKey: async (label, key) => {
    await ipcRenderer.invoke(IPC.subtitlesAddKey, subtitleKeyAddSchema.parse({ label, key }));
  },
  renameKey: async (id, label) => {
    await ipcRenderer.invoke(IPC.subtitlesRenameKey, subtitleKeyRenameSchema.parse({ id, label }));
  },
  removeKey: async (id) => {
    await ipcRenderer.invoke(IPC.subtitlesRemoveKey, subtitleKeyIdSchema.parse(id));
  },
  moveKey: async (id, direction) => {
    await ipcRenderer.invoke(IPC.subtitlesMoveKey, subtitleKeyMoveSchema.parse({ id, direction }));
  },
  recheckKeys: async () => {
    await ipcRenderer.invoke(IPC.subtitlesRecheckKeys);
  },
  onCloudState: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = subtitleCloudStateSchema.safeParse(payload);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(IPC.subtitlesCloudState, handler);
    return () => {
      ipcRenderer.removeListener(IPC.subtitlesCloudState, handler);
    };
  },
};

const history: HostBridgeApi['history'] = {
  append: async (input) => {
    await ipcRenderer.invoke(HISTORY_IPC.append, historyAppendSchema.parse(input));
  },
  get: async (code, session) =>
    historyEntriesResultSchema.parse(
      await ipcRenderer.invoke(HISTORY_IPC.get, historyRoomSchema.parse({ code, session })),
    ),
  sessions: async (code) =>
    historySessionsResultSchema.parse(
      await ipcRenderer.invoke(HISTORY_IPC.sessions, historyRoomSchema.parse({ code })),
    ),
  summary: async (code) =>
    historySummarySchema.parse(
      await ipcRenderer.invoke(HISTORY_IPC.summary, historyRoomSchema.parse({ code })),
    ),
  copy: async (code, session) =>
    historyCopyResultSchema.parse(
      await ipcRenderer.invoke(HISTORY_IPC.copy, historyRoomSchema.parse({ code, session })),
    ),
  exportTxt: async (code, session) =>
    historyExportResultSchema.parse(
      await ipcRenderer.invoke(HISTORY_IPC.export, historyRoomSchema.parse({ code, session })),
    ),
  delete: async (code, session) => {
    await ipcRenderer.invoke(HISTORY_IPC.delete, historyRoomSchema.parse({ code, session }));
  },
  prune: async (liveCodes) => {
    await ipcRenderer.invoke(HISTORY_IPC.prune, historyPruneSchema.parse({ liveCodes }));
  },
  deleteAll: async () => {
    await ipcRenderer.invoke(HISTORY_IPC.deleteAll);
  },
  getSubtitlePrefs: async () =>
    subtitlePrefsSchema.parse(await ipcRenderer.invoke(HISTORY_IPC.getSubtitlePrefs)),
  setSubtitlePrefs: async (prefs) =>
    subtitlePrefsSchema.parse(
      await ipcRenderer.invoke(HISTORY_IPC.setSubtitlePrefs, subtitlePrefsSchema.parse(prefs)),
    ),
};

const browser: HostBridgeApi['browser'] = {
  open: async () => browserStateSchema.parse(await ipcRenderer.invoke(BROWSER_IPC.open)),
  close: async () => {
    await ipcRenderer.invoke(BROWSER_IPC.close);
  },
  setBounds: async (bounds) => {
    await ipcRenderer.invoke(BROWSER_IPC.setBounds, browserBoundsSchema.parse(bounds));
  },
  navigate: async (address) =>
    browserNavigateResultSchema.parse(
      await ipcRenderer.invoke(BROWSER_IPC.navigate, browserAddressSchema.parse(address)),
    ),
  command: async (command) => {
    await ipcRenderer.invoke(BROWSER_IPC.command, browserCommandSchema.parse(command));
  },
  getState: async () => browserStateSchema.parse(await ipcRenderer.invoke(BROWSER_IPC.getState)),
  onState: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = browserStateSchema.safeParse(payload);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(BROWSER_IPC.state, handler);
    return () => {
      ipcRenderer.removeListener(BROWSER_IPC.state, handler);
    };
  },
  onShortcut: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = browserShortcutSchema.safeParse(payload);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(BROWSER_IPC.shortcut, handler);
    return () => {
      ipcRenderer.removeListener(BROWSER_IPC.shortcut, handler);
    };
  },
  getPrefs: async () => browserPrefsSchema.parse(await ipcRenderer.invoke(BROWSER_IPC.getPrefs)),
  setPrefs: async (prefs) =>
    browserPrefsSchema.parse(
      await ipcRenderer.invoke(BROWSER_IPC.setPrefs, browserPrefsUpdateSchema.parse(prefs)),
    ),
  clearData: async () => {
    await ipcRenderer.invoke(BROWSER_IPC.clearData);
  },
  setCaptions: async (captions) => {
    await ipcRenderer.invoke(BROWSER_IPC.setCaptions, captionViewSchema.parse(captions));
  },
  onCaptionDrag: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = captionDragSchema.safeParse(payload);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(BROWSER_IPC.captionDrag, handler);
    return () => {
      ipcRenderer.removeListener(BROWSER_IPC.captionDrag, handler);
    };
  },
};

const floats: HostBridgeApi['floats'] = {
  getPrefs: async () => floatPrefsSchema.parse(await ipcRenderer.invoke(FLOAT_IPC.getPrefs)),
  setPrefs: async (prefs) =>
    floatPrefsSchema.parse(
      await ipcRenderer.invoke(FLOAT_IPC.setPrefs, floatPrefsUpdateSchema.parse(prefs)),
    ),
  onPrefs: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = floatPrefsSchema.safeParse(payload);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(FLOAT_IPC.prefs, handler);
    return () => {
      ipcRenderer.removeListener(FLOAT_IPC.prefs, handler);
    };
  },
  setCaptions: async (rows) => {
    await ipcRenderer.invoke(FLOAT_IPC.setCaptions, floatCaptionsSchema.parse(rows));
  },
  setLive: async (live) => {
    await ipcRenderer.invoke(FLOAT_IPC.setLive, floatLiveSchema.parse(live));
  },
};

// One method per IPC message. Never expose ipcRenderer itself.
const api: HostBridgeApi = {
  subtitles,
  history,
  updates,
  browser,
  floats,
  openLogs: async () => openLogsResultSchema.parse(await ipcRenderer.invoke(IPC.openLogs)),
  openExternalLink: async (id) => {
    await ipcRenderer.invoke(IPC.openExternalLink, externalLinkIdSchema.parse(id));
  },
  log: async (entry) => {
    await ipcRenderer.invoke(IPC.log, logEntrySchema.parse(entry));
  },
  getAppInfo: async () => appInfoSchema.parse(await ipcRenderer.invoke(IPC.getAppInfo)),
  getConfig: async () => appConfigSchema.parse(await ipcRenderer.invoke(IPC.getConfig)),
  getEnvironmentState: async () =>
    environmentStateSchema.parse(await ipcRenderer.invoke(IPC.getEnvironmentState)),
  setEnvironmentSelection: async (selection) =>
    setEnvironmentSelectionResultSchema.parse(
      await ipcRenderer.invoke(
        IPC.setEnvironmentSelection,
        environmentSelectionSchema.parse(selection),
      ),
    ),
  checkServerAddress: async (address) =>
    checkServerAddressResultSchema.parse(
      await ipcRenderer.invoke(
        IPC.checkServerAddress,
        checkServerAddressPayloadSchema.parse({ address }),
      ),
    ),
  checkServer: async (serverId) =>
    checkServerAddressResultSchema.parse(
      await ipcRenderer.invoke(IPC.checkServer, checkServerPayloadSchema.parse({ serverId })),
    ),
  getAlertPrefs: async () => alertPrefsSchema.parse(await ipcRenderer.invoke(IPC.getAlertPrefs)),
  setAlertPrefs: async (prefs) =>
    alertPrefsSchema.parse(
      await ipcRenderer.invoke(IPC.setAlertPrefs, alertPrefsSchema.parse(prefs)),
    ),
  addServer: async (address, force) =>
    serverListResultSchema.parse(
      await ipcRenderer.invoke(IPC.addServer, addServerPayloadSchema.parse({ address, force })),
    ),
  removeServer: async (serverId) =>
    serverListResultSchema.parse(
      await ipcRenderer.invoke(IPC.removeServer, removeServerPayloadSchema.parse({ serverId })),
    ),
  restartApp: async () => {
    await ipcRenderer.invoke(IPC.restartApp);
  },
  setContentProtection: async (enabled) =>
    contentProtectionPayloadSchema.parse(
      await ipcRenderer.invoke(
        IPC.setContentProtection,
        contentProtectionPayloadSchema.parse(enabled),
      ),
    ),
  controlWindow: async (action) => {
    await ipcRenderer.invoke(IPC.windowControl, windowControlSchema.parse(action));
  },
  getWindowState: async () => windowStateSchema.parse(await ipcRenderer.invoke(IPC.getWindowState)),
  onWindowState: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = windowStateSchema.safeParse(payload);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(IPC.windowState, handler);
    return () => {
      ipcRenderer.removeListener(IPC.windowState, handler);
    };
  },
  getAlwaysOnTop: async () =>
    alwaysOnTopPayloadSchema.parse(await ipcRenderer.invoke(IPC.getAlwaysOnTop)),
  setAlwaysOnTop: async (on) =>
    alwaysOnTopPayloadSchema.parse(
      await ipcRenderer.invoke(IPC.setAlwaysOnTop, alwaysOnTopPayloadSchema.parse(on)),
    ),
  onWindowVisibility: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = windowVisibilitySchema.safeParse(payload);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(IPC.windowVisibility, handler);
    return () => {
      ipcRenderer.removeListener(IPC.windowVisibility, handler);
    };
  },
  setClickThrough: async (on) =>
    clickThroughPayloadSchema.parse(
      await ipcRenderer.invoke(IPC.setClickThrough, clickThroughPayloadSchema.parse(on)),
    ),
  onClickThroughChange: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = clickThroughPayloadSchema.safeParse(payload);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(IPC.clickThroughChanged, handler);
    return () => {
      ipcRenderer.removeListener(IPC.clickThroughChanged, handler);
    };
  },
  onOpacityChange: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = opacityPayloadSchema.safeParse(payload);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(IPC.opacityChanged, handler);
    return () => {
      ipcRenderer.removeListener(IPC.opacityChanged, handler);
    };
  },
  takePendingJoinCode: async () =>
    pendingLinkResultSchema.parse(await ipcRenderer.invoke(IPC.takePendingLink)),
  onJoinLink: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = joinLinkCodeSchema.safeParse(payload);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(IPC.joinLink, handler);
    return () => {
      ipcRenderer.removeListener(IPC.joinLink, handler);
    };
  },
  setOpacity: async (opacity) =>
    opacityPayloadSchema.parse(
      await ipcRenderer.invoke(IPC.setOpacity, opacityPayloadSchema.parse(opacity)),
    ),
  login: async (email, password) =>
    signInResultSchema.parse(
      await ipcRenderer.invoke(IPC.login, loginPayloadSchema.parse({ email, password })),
    ),
  register: async (email, password, displayName) =>
    signInResultSchema.parse(
      await ipcRenderer.invoke(
        IPC.register,
        registerPayloadSchema.parse({ email, password, displayName }),
      ),
    ),
  refreshSession: async () =>
    refreshSessionResultSchema.parse(await ipcRenderer.invoke(IPC.refreshSession)),
  clearRefreshToken: async () => {
    await ipcRenderer.invoke(IPC.clearRefreshToken);
  },
  listCaptureSources: async () =>
    captureSourcesResultSchema.parse(await ipcRenderer.invoke(IPC.listCaptureSources)),
  copyText: async (text) => {
    await ipcRenderer.invoke(IPC.copyText, copyTextSchema.parse(text));
  },
  copySubtitleText: async (text) => {
    await ipcRenderer.invoke(IPC.copySubtitleText, copySubtitleTextSchema.parse(text));
  },
  getKeymap: async () => keymapSchema.parse(await ipcRenderer.invoke(IPC.getKeymap)),
  setShortcut: async (action, accelerator) =>
    setShortcutResultSchema.parse(
      await ipcRenderer.invoke(
        IPC.setShortcut,
        setShortcutPayloadSchema.parse({ action, accelerator }),
      ),
    ),
  getKeyEnabled: async () => keyEnabledSchema.parse(await ipcRenderer.invoke(IPC.getKeyEnabled)),
  setKeyEnabled: async (action, enabled) =>
    setKeyEnabledResultSchema.parse(
      await ipcRenderer.invoke(
        IPC.setKeyEnabled,
        setKeyEnabledPayloadSchema.parse({ action, enabled }),
      ),
    ),
  armComputerSound: async () =>
    armComputerSoundResultSchema.parse(await ipcRenderer.invoke(IPC.armComputerSound)),
  selectCaptureSource: async (id) =>
    selectCaptureSourceResultSchema.parse(
      await ipcRenderer.invoke(IPC.selectCaptureSource, captureSourceIdSchema.parse(id)),
    ),
};

contextBridge.exposeInMainWorld('hostbridge', api);
