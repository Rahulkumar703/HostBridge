// Build-time variables for the main process (electron-vite exposes MAIN_VITE_* to main code).
interface ImportMetaEnv {
  readonly MAIN_VITE_API_URL?: string;
  readonly MAIN_VITE_LIVEKIT_URL?: string;
  readonly MODE: string;
}

/** All environments' API and LiveKit addresses, baked in by electron.vite.config.ts (ADR-0020). */
declare const __HOSTBRIDGE_ENVIRONMENTS__: readonly {
  readonly id: 'dev' | 'preprod' | 'prod';
  readonly apiUrl: string | null;
  readonly livekitUrl: string | null;
}[];
