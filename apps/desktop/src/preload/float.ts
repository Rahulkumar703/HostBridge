import { contextBridge, ipcRenderer } from 'electron';
import {
  BROWSER_IPC,
  browserAddressSchema,
  browserBoundsSchema,
  browserCommandSchema,
  browserNavigateResultSchema,
  browserStateSchema,
  FLOAT_BROWSER_IPC,
  floatIndicatorsSchema,
  type FloatBrowserApi,
} from '@hostbridge/shared';

/** Preload of the browser's own window (ADR-0039): only what its bar needs. */
const api: FloatBrowserApi = {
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
  navigate: async (address) =>
    browserNavigateResultSchema.parse(
      await ipcRenderer.invoke(BROWSER_IPC.navigate, browserAddressSchema.parse(address)),
    ),
  command: async (command) => {
    await ipcRenderer.invoke(BROWSER_IPC.command, browserCommandSchema.parse(command));
  },
  setBounds: async (bounds) => {
    await ipcRenderer.invoke(BROWSER_IPC.setBounds, browserBoundsSchema.parse(bounds));
  },
  close: async () => {
    await ipcRenderer.invoke(BROWSER_IPC.close);
  },
  attach: async () => {
    await ipcRenderer.invoke(FLOAT_BROWSER_IPC.attach);
  },
  getIndicators: async () =>
    floatIndicatorsSchema.parse(await ipcRenderer.invoke(FLOAT_BROWSER_IPC.getIndicators)),
  onIndicators: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = floatIndicatorsSchema.safeParse(payload);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(FLOAT_BROWSER_IPC.indicators, handler);
    return () => {
      ipcRenderer.removeListener(FLOAT_BROWSER_IPC.indicators, handler);
    };
  },
  onToggleLock: (listener) => {
    const handler = (): void => listener();
    ipcRenderer.on(FLOAT_BROWSER_IPC.toggleLock, handler);
    return () => {
      ipcRenderer.removeListener(FLOAT_BROWSER_IPC.toggleLock, handler);
    };
  },
};

contextBridge.exposeInMainWorld('hostbridgeFloat', api);
