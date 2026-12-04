import { contextBridge, ipcRenderer } from 'electron';
import {
  appConfigSchema,
  appInfoSchema,
  captureSourceIdSchema,
  contentProtectionPayloadSchema,
  opacityPayloadSchema,
  clickThroughPayloadSchema,
  joinLinkCodeSchema,
  windowControlSchema,
  windowStateSchema,
  pendingLinkResultSchema,
  copyTextSchema,
  captureSourcesResultSchema,
  selectCaptureSourceResultSchema,
  IPC,
  keymapSchema,
  setShortcutPayloadSchema,
  setShortcutResultSchema,
  loadRefreshTokenResultSchema,
  refreshTokenPayloadSchema,
  saveRefreshTokenResultSchema,
  type HostBridgeApi,
} from '@hostbridge/shared';

// One method per IPC message. Never expose ipcRenderer itself.
const api: HostBridgeApi = {
  getAppInfo: async () => appInfoSchema.parse(await ipcRenderer.invoke(IPC.getAppInfo)),
  getConfig: async () => appConfigSchema.parse(await ipcRenderer.invoke(IPC.getConfig)),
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
  saveRefreshToken: async (token) =>
    saveRefreshTokenResultSchema.parse(
      await ipcRenderer.invoke(IPC.saveRefreshToken, refreshTokenPayloadSchema.parse(token)),
    ),
  loadRefreshToken: async () =>
    loadRefreshTokenResultSchema.parse(await ipcRenderer.invoke(IPC.loadRefreshToken)),
  clearRefreshToken: async () => {
    await ipcRenderer.invoke(IPC.clearRefreshToken);
  },
  listCaptureSources: async () =>
    captureSourcesResultSchema.parse(await ipcRenderer.invoke(IPC.listCaptureSources)),
  copyText: async (text) => {
    await ipcRenderer.invoke(IPC.copyText, copyTextSchema.parse(text));
  },
  getKeymap: async () => keymapSchema.parse(await ipcRenderer.invoke(IPC.getKeymap)),
  setShortcut: async (action, accelerator) =>
    setShortcutResultSchema.parse(
      await ipcRenderer.invoke(
        IPC.setShortcut,
        setShortcutPayloadSchema.parse({ action, accelerator }),
      ),
    ),
  selectCaptureSource: async (id) =>
    selectCaptureSourceResultSchema.parse(
      await ipcRenderer.invoke(IPC.selectCaptureSource, captureSourceIdSchema.parse(id)),
    ),
};

contextBridge.exposeInMainWorld('hostbridge', api);
