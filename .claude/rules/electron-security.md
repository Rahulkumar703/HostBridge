---
paths:
  - 'apps/desktop/src/main/**'
  - 'apps/desktop/src/preload/**'
  - 'apps/desktop/electron.vite.config.ts'
  - 'apps/desktop/electron-builder.yml'
---

# Electron security rules

Design: `docs/architecture/ELECTRON_ARCHITECTURE.md`, `SECURITY_ARCHITECTURE.md`. A change that weakens any item below needs an ADR and the user's approval.

- **Never change** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity`. Preload stays sandbox-compatible: only `electron` imports, everything else bundled.
- **Preload:** one method per IPC message via `contextBridge`. Never expose `ipcRenderer`, `send` or `invoke` directly.
- **Adding an IPC channel**, in this order: constant and Zod schemas in `packages/shared` (`IPC`, payload and result schemas, `HostBridgeApi` method) → handler registered through `handle()` in `src/main/ipc.ts` (it checks sender and parses input) → preload method that parses the result → test for the new schema and sender rules. Never `ipcMain.handle` directly.
- **Trust:** `trust.ts` decides what the app origin is. Compare protocol and host, never substrings. Dev server origin only when not packaged.
- **Permissions:** keep deny-by-default; only `media` and `display-capture` for the app origin.
- **CSP:** strict in production. When adding the API or LiveKit origins, add the exact origins to `connect-src` only; no wildcards, no `unsafe-eval`, no `unsafe-inline` outside dev.
- **Navigation:** no new windows (the window-open handler only denies), no remote code in the UI. Guard `will-navigate`, `will-frame-navigate` and `will-redirect` with `trust.ts`, using the `details.url` form (the `(event, url)` form is deprecated). External links, when needed, go through a dedicated IPC method called from a click handler, then `shell.openExternal` for `https:` URLs only.
- **Packaging:** keep the `electronFuses` in `electron-builder.yml` (no run-as-node, no Node env or inspect flags, asar integrity and only-load-from-asar on). Use `pack:win:test` (inspect enabled) only to run the Playwright smoke test against a packaged build; never ship it.
- **Window rules:** no `Tray`, `skipTaskbar: true`, hide only while the toggle shortcut is registered, capture exclusion applied before the window is first shown. Closing the window quits.
- **Capture:** sources come only from the app's own picker; `setDisplayMediaRequestHandler` grants a fresh one-time selection and nothing else.
- **Secrets:** tokens only through `safeStorage` async methods; never in files, logs or `localStorage`.
- Check Electron docs (Context7) before using an API; no deprecated or experimental APIs.
