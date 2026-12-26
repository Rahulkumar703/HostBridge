import type { BrowserWindow, BrowserWindowConstructorOptions, WebContents } from 'electron';
import { isWebUrl } from './address';
import { fixPage } from './page-fixes';

/** How every website page runs: no preload, no Node, sandboxed. */
export function browserWebPreferences(isPackaged: boolean) {
  return {
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    nodeIntegrationInWorker: false,
    // window.open features may ask for these, so they are set on purpose.
    webviewTag: false,
    webSecurity: true,
    safeDialogs: true,
    devTools: !isPackaged,
  } as const;
}

export interface BrowserGuardDeps {
  /** False when browser mode is closed or enough pop-ups are open. */
  canOpenPopup(): boolean;
  popupOptions(): BrowserWindowConstructorOptions;
  /** A pop-up was created (hidden); it gets the window's state before it shows. */
  adoptPopup(popup: BrowserWindow, url: string): void;
  log(event: string, data?: Record<string, string>): void;
}

/**
 * The rules for the website view and every pop-up it opens (ADR-0033). These contents are exempt
 * from the app-wide navigation lock and may only open http and https.
 */
export function guardBrowserContents(contents: WebContents, deps: BrowserGuardDeps): void {
  const block = (kind: string): void => deps.log('navigation-blocked', { kind });
  const webOnly =
    (kind: string) =>
    (event: { url: string; preventDefault(): void }): void => {
      if (isWebUrl(event.url)) return;
      event.preventDefault();
      block(kind);
    };
  fixPage(contents);
  contents.on('will-navigate', webOnly('navigate'));
  contents.on('will-redirect', webOnly('redirect'));
  contents.on('will-frame-navigate', (event) => {
    // Sub-frames may start empty (bot checks and sign-in widgets do this).
    if (!event.isMainFrame && /^about:(blank|srcdoc)$/.test(event.url)) return;
    webOnly('frame')(event);
  });

  contents.setWindowOpenHandler(({ url }) => {
    // Some sign-in buttons open an empty window first; where it goes next is guarded the same way.
    if (url !== 'about:blank' && !isWebUrl(url)) {
      block('window-open');
      return { action: 'deny' };
    }
    if (!deps.canOpenPopup()) {
      deps.log('popup-denied');
      return { action: 'deny' };
    }
    return { action: 'allow', overrideBrowserWindowOptions: deps.popupOptions() };
  });
  contents.on('did-create-window', (popup, details) => deps.adoptPopup(popup, details.url));
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
    block('webview');
  });
  // A website cannot move or resize a window (window.moveTo, window.resizeTo).
  contents.on('content-bounds-updated', (event) => event.preventDefault());

  // A website cannot hold the app open with "are you sure you want to leave".
  contents.on('will-prevent-unload', (event) => event.preventDefault());
  // Never pick a Bluetooth device for a website (Electron would otherwise choose one).
  contents.on('select-bluetooth-device', (event, _devices, callback) => {
    event.preventDefault();
    callback('');
  });
}
