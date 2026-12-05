// Build-time variables for the main process (electron-vite exposes MAIN_VITE_* to main code).
interface ImportMetaEnv {
  readonly MAIN_VITE_API_URL?: string;
  readonly MAIN_VITE_LIVEKIT_URL?: string;
  readonly MODE: string;
}
