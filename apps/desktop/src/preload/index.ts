import { contextBridge, ipcRenderer } from 'electron';
import { appConfigSchema, appInfoSchema, IPC, type HostBridgeApi } from '@hostbridge/shared';

// One method per IPC message. Never expose ipcRenderer itself.
const api: HostBridgeApi = {
  getAppInfo: async () => appInfoSchema.parse(await ipcRenderer.invoke(IPC.getAppInfo)),
  getConfig: async () => appConfigSchema.parse(await ipcRenderer.invoke(IPC.getConfig)),
};

contextBridge.exposeInMainWorld('hostbridge', api);
