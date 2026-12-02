import { contextBridge, ipcRenderer } from 'electron';
import {
  appConfigSchema,
  appInfoSchema,
  captureSourceIdSchema,
  captureSourcesResultSchema,
  selectCaptureSourceResultSchema,
  IPC,
  loadRefreshTokenResultSchema,
  refreshTokenPayloadSchema,
  saveRefreshTokenResultSchema,
  type HostBridgeApi,
} from '@hostbridge/shared';

// One method per IPC message. Never expose ipcRenderer itself.
const api: HostBridgeApi = {
  getAppInfo: async () => appInfoSchema.parse(await ipcRenderer.invoke(IPC.getAppInfo)),
  getConfig: async () => appConfigSchema.parse(await ipcRenderer.invoke(IPC.getConfig)),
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
  selectCaptureSource: async (id) =>
    selectCaptureSourceResultSchema.parse(
      await ipcRenderer.invoke(IPC.selectCaptureSource, captureSourceIdSchema.parse(id)),
    ),
};

contextBridge.exposeInMainWorld('hostbridge', api);
