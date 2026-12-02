import { contextBridge, ipcRenderer } from 'electron';
import { appInfoSchema, IPC, type HostBridgeApi } from '@hostbridge/shared';

// One method per IPC message. Never expose ipcRenderer itself.
const api: HostBridgeApi = {
  getAppInfo: async () => appInfoSchema.parse(await ipcRenderer.invoke(IPC.getAppInfo)),
};

contextBridge.exposeInMainWorld('hostbridge', api);
