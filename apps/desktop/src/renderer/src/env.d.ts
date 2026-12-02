/// <reference types="vite/client" />
import type { HostBridgeApi } from '@hostbridge/shared';

declare global {
  interface Window {
    /** Exposed by the preload script. The only bridge to the main process. */
    hostbridge: HostBridgeApi;
  }
}

export {};
