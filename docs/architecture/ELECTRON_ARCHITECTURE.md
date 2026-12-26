# HostBridge: Electron Architecture

_Written 2026-12-02 (Phase D). **PROPOSED design, nothing is implemented.** Electron 45 line (`TECHNOLOGY_SELECTION.md`). API behavior below was checked against Electron's current documentation unless marked "verify"._

## 1. Process model

```mermaid
flowchart TB
  subgraph Main[Main process - privileged]
    WM[Window manager]
    SC[Shortcut manager]
    CAP[Capture source service]
    SET[Settings store]
    SEC[Secure token store]
    PWR[Power and crash handlers]
    IPCM[IPC handlers - validate every call]
  end
  subgraph Pre[Preload - sandboxed bridge]
    BR[window.hostbridge - one method per IPC channel]
  end
  subgraph Ren[Renderer - React, no Node]
    UI[UI and state]
    LK[livekit-client - WebRTC]
  end
  UI --> BR --> IPCM
  Main -- events --> BR --> UI
```

- **Main:** the only place for privileged APIs (windows, shortcuts, capture sources, files, `safeStorage`, power events).
- **Preload:** exposes a small typed object through `contextBridge`. **One method per IPC message**; never `ipcRenderer` itself (Electron's own guidance: exposing raw `send` lets any page send arbitrary IPC).
- **Renderer:** React UI and the LiveKit client. No Node, no direct Electron APIs. WebRTC media stays in the renderer process.
- **Shared contracts:** IPC channel names, payload and result schemas (Zod) live in `packages/shared`; both sides import them.
- **Utility process (v2):** local speech-to-text, not built now.

Window settings (SEC-01, mandatory): `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity` on, `backgroundThrottling: false` (audio keeps running while hidden, NFR-05).

## 2. Renderer origin and content security

- Production loads the UI from a **custom scheme** (working name `app://hostbridge`) registered as privileged (secure and standard) so the page has a real, stable origin; this makes sender checks and `getUserMedia` (needs a secure context) straightforward. **Verify in M1** that the scheme works with `getUserMedia` and LiveKit.
- Development uses the Vite dev server origin, accepted **only when the app is not packaged**.
- **Content-Security-Policy** (SEC-03), starting point: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' <API origin> <LiveKit https and wss origins>; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`. Tightened or relaxed only with a written reason.
- No remote code is loaded into the main UI. **Navigation:** `will-navigate` blocks anything outside the app origin; `setWindowOpenHandler` denies new windows; external links open in the default browser only for `https:` URLs and only after a user action.

## 3. Application lifecycle

1. `app.requestSingleInstanceLock()`: a second launch exits and the first instance shows and focuses its window (FR-07). The `second-instance` event also receives the command line, which carries an app link on Windows (see section 6).
2. Create the window **hidden**, apply content protection, then show (section 5).
3. Register shortcuts (section 4), the permission handlers (section 8) and IPC handlers.
4. **Closing the window quits the app** (FR-09). Hiding is a separate action (the toggle key).
5. No `Tray` object is ever created (D-06). The window has `skipTaskbar: true` (FR-07).
6. **Implemented 2026-12-03:** the window is always on top (D-19), there is no menu bar (`Menu.setApplicationMenu(null)`), and a right-click Cut/Copy/Paste menu exists for text fields (`context-menu.ts`). Copying a room code goes through the validated `clipboard:copyText` channel (write only).
7. **Implemented 2026-12-04 (window as built):** frameless window (`frame: false`) with the app's own title bar (icon, name, minimize, maximize or restore, close; D-24) that stays above dialogs and the full-window video; `type: 'toolbar'`, a Windows tool window that never appears in Alt+Tab or the taskbar (D-23, read back from the packaged window: `WS_EX_TOOLWINDOW` set, `WS_EX_APPWINDOW` not); no window icon of its own, so Task Manager shows the exe's Task Manager icon while the installer and Start Menu shortcut use the app icon; window opacity 30% to 100% (D-22); three window-control IPC channels (`window:control`, `window:getState`, `window:state`). A minimized window has no taskbar button, so it comes back with the hide/show key or the Start Menu icon (the second start restores it).

## 4. Window visibility and shortcuts (D-03)

**One toggle key** hides and shows the window; it is user-remappable. Default keys beyond the ones below are still open (Q-12).

**Implemented (decision, remappable key map):** four actions (`toggleWindow`, `toggleMicrophone`, `toggleCamera`, `toggleLock`) with defaults `Ctrl+\`, `Ctrl+D`, `Ctrl+E`, `Ctrl+L` (`packages/shared/src/keymap.ts`). Accepted keys: 1-3 modifiers from Control, Alt, Shift (at least one Control or Alt, no Meta/Super) plus one key from A-Z, 0-9, F1-F12 or `\ / ; ' , . - = [ ] \``. IPC: `keymap:get` and `keymap:set` (`{action, accelerator | null}`, null resets to default; result `{ok:true, keymap}` or `{ok:false, reason:'invalid'|'duplicate'|'unavailable'}`). The map is stored in `userData/keymap.json` (`keymap-store.ts`; a missing or damaged file means defaults, invalid entries are ignored). Only `toggleWindow` is a global shortcut: `shortcuts.ts` re-registers it and restores the old key if the new one fails (result `unavailable`). The other three are in-app keys: main only stores them, the renderer handles the key presses. Re-registration after sleep resume is not implemented yet.

**Window keys (D-21, D-25), all remappable and global:** next corner `Ctrl+Alt+C`, next preset size `Ctrl+Alt+S` (640x420, 960x640, 1280x800), nudge `Ctrl+Alt+Arrow keys`, window more solid `Ctrl+Alt+=`, more transparent `Ctrl+Alt+-`, scroll the website in the browser up `Ctrl+Alt+U` or down `Ctrl+Alt+D`, send a screenshot to ChatGPT in the browser `Ctrl+Alt+Enter` (ADR-0033). They act only while the window is visible. All global keys are registered again after sleep and screen unlock (`powerMonitor`); if the hide/show key cannot come back while the window is hidden, the window is shown (FR-10).

```mermaid
stateDiagram-v2
  [*] --> Visible
  Visible --> Hidden: toggle key (only if toggle is registered)
  Hidden --> Visible: toggle key or Start Menu launch
  Visible --> [*]: close window
  Hidden --> [*]: quit
```

Rules that keep the window recoverable (FR-10, non-negotiable 8):

- `globalShortcut.register()` returns `false` when another app already owns the key, and it fails silently otherwise (Electron docs). So the shortcut manager **checks the return value** and reports conflicts to the user.
- **The window may only be hidden while the toggle key is currently registered.** If registration fails at start, the window stays visible and the settings screen shows the problem; if a remap fails, the previous key is restored.
- Start Menu launch is always a fallback: the second instance focuses the existing window (section 3).
- Shortcuts are re-registered after resume from sleep and after the screen is unlocked (built 2026-12-04; if the hide/show key cannot come back while the window is hidden, the window is shown) and when the setting changes. They are unregistered on quit.
- Per D-02, **no indicator is required while the window is hidden**. Hiding is allowed at any time, including during a call or share.
- Hide uses `win.hide()` (the window leaves the screen), not minimize. On hide, main sends a `window:visibilityChanged` event so the renderer pauses video rendering and decoding while audio continues (NFR-04). On show, it resumes.

## 5. Capture exclusion (FR-04, D-04)

- **Default: on.** `win.setContentProtection(true)` is applied right after the window is created and **before it is first shown**, because the documented behavior is that the change takes effect with the next desktop composition, not when the call returns.
- On Windows 10 2004 and later the window is excluded from capture entirely; older builds would show a black window (documentation). This matches NFR-10.
- The setting is a visible toggle in the UI showing its current state. It is stored in the settings file.
- Protection also applies in a Windows remote session (documentation). This is acceptable and noted in the user documentation.
- This feature is a privacy feature (requirement section 9). There is no secret capture and no process impersonation.

## 6. App links (D-10, ADR-0007)

**Implemented 2026-12-04 (M3):** `parseJoinLink` (shared) accepts only `hostbridge://join/<CODE>` (no user info, port, query, fragment, extra path or escapes; at most 100 characters; code upper-cased and checked). Main finds the link in `process.argv` (cold start) and in `second-instance` (running app), holds it until the UI asks (`app:takePendingLink`) or sends it live (`app:joinLink`). The UI only fills the join form (`prefill`); a link is ignored while in a call. `setAsDefaultProtocolClient` runs only in the packaged app. **Hardened 2026-12-05 (D-32):** the link is registered as `"HostBridge.exe" -- "%1"` so a crafted link cannot add Chromium switches; test launches with their own profile never register it. **Not done:** the uninstall cleanup of the registry key (needs the NSIS installer, M5) and a test with a real install.

- Registration: **at runtime**, the packaged app calls `app.setAsDefaultProtocolClient('hostbridge')`, which writes the current user's Windows registry entries (Electron docs). electron-builder's `protocols` option is documented as **macOS only** (checked in Phase H), so the NSIS installer does not do this. Open points, to test with a real install: a first launch is needed before links work; the uninstaller may leave the registry entry behind, which needs an NSIS uninstall macro (`customUnInstall`) or an explicit `app.removeAsDefaultProtocolClient` step; the dev build must not register the scheme.
- Cold start: the link arrives in `process.argv`. Running app: it arrives in the `second-instance` command line (the Electron-documented Windows pattern).
- **Handling rule:** parse with a strict URL parser and a schema (`join` action only, code format check). The result only **opens the join screen with the code filled in**. It never joins, shares, or changes settings by itself.

## 7. Activity indicator (FR-11, D-02)

While the window is visible, the call UI shows clearly whether the mic, camera and screen share are on, with one control per item to stop it. There is no indicator requirement while the window is hidden (decision D-02). Windows' own mic and camera indicators still apply.

## 8. Permissions, devices and capture sources

- **Permission handlers (SEC-04):** `setPermissionRequestHandler` and `setPermissionCheckHandler` allow only `media` (camera, mic) and `display-capture`, and only when the requesting origin is the app origin. Everything else is denied. Electron reports screen capture as `display-capture`, separate from `media`.
- **Mic is never exclusive (FR-05):** use the standard `getUserMedia` / LiveKit mic capture, which uses Windows shared mode. The app never sets exclusive-mode constraints. Verified in M1 with a second app recording at the same time (AC-04).
- **Screen picker flow (no secret capture):**
  1. Renderer asks main for sources (`capture:listSources`); main uses `desktopCapturer.getSources` and returns names and thumbnails. The app's own window is left out of the list.
  2. The user picks one in the app's own picker. The renderer sends `capture:selectSource`; main stores that choice for a few seconds.
  3. The renderer calls `getDisplayMedia` (through LiveKit). The `setDisplayMediaRequestHandler` grants **only** the stored choice, once, then clears it. Without a fresh choice, it denies the request.
  - Exception (decision): `armComputerSound` stores a one-time, click-initiated, short-lived audio-only grant. If no video selection is fresh, the handler then grants `{ audio: 'loopback' }` (no video) once, for the main frame and trusted origin only; a picked video selection always wins. The renderer shows the capture indicator while it is active.
  4. System audio (`loopback`) is not requested in v1 (Q-08 open).
- Multiple monitors: the list contains every screen; each is its own source.

## 9. Sleep, resume, crashes, failures

- **Sleep/resume (FR-14):** `powerMonitor` `suspend` and `resume` events (and lock/unlock) are forwarded to the renderer, which marks the call as interrupted and runs the rejoin or clean-end flow. Shortcuts are re-registered on resume.
- **Renderer crash (FR-15):** on `render-process-gone`, main reloads the window and returns to the sign-in or join screen with a clear message; if a call was active it offers to rejoin.
- **Child process crash:** `child-process-gone` is logged.
- **Main process errors:** uncaught errors are logged (no call content) and the app exits cleanly; it never hangs hidden.
- **API failures (FR-16):** requests retry with exponential backoff and a hard retry limit, then show a clear error. No polling loops.
- **Update failure never blocks start (NFR-08):** updates, when added, run after the window is up and are fully wrapped in error handling.

## 10. IPC design

Every channel follows `domain:action`, has a Zod schema for input and output in `packages/shared`, and is registered through one helper that:

1. checks `event.senderFrame` is the main frame of the app window and its **origin** equals the app origin (Electron's documented pattern; origin, not URL),
2. parses the payload with Zod and rejects anything invalid,
3. returns a typed result, never throws raw errors to the renderer.

| Channel (draft) | Direction | Purpose |
|---|---|---|
| `settings:get`, `settings:set` | renderer to main | Shortcut keys, content protection, last devices, window bounds |
| `window:toggle`, `window:move`, `window:resize` | renderer to main | Same actions as the shortcuts, for the settings UI |
| `shortcut:test`, `shortcut:set` | renderer to main | Conflict detection and remap |
| `capture:listSources`, `capture:selectSource` | renderer to main | Screen picker (section 8) |
| `auth:saveRefreshToken`, `auth:loadRefreshToken`, `auth:clear` | renderer to main | Token in `safeStorage` (below) |
| `window:visibilityChanged`, `power:state`, `deeplink:join` | main to renderer | Events |

## 11. Local data

- **Settings file** in the user data folder (validated by Zod on read; invalid values fall back to defaults). No extra dependency.
- **Refresh token:** encrypted with `safeStorage` and stored in a file; never in `localStorage` (SEC-05). Use the **asynchronous** API (`encryptStringAsync` / `decryptStringAsync`): Electron deprecated the synchronous methods and removes them in Electron 46.
- **Logs:** rotating local file, no call content, no tokens.

## 12. Packaging

electron-builder with an **NSIS** installer, Start Menu shortcut, per-user install by default, app link registration, GitHub Releases as the publish target. Auto-update (`electron-updater`) is not wired until Q-10 and Q-11 are decided. Details are verified in Phase F.

## 13. Test hooks

Playwright (Electron mode, experimental) covers: sign-in, join, hide/show with the toggle key, single instance, app link opens join screen only. Unit tests cover the IPC helper, the shortcut manager and the link parser. IPC validation and shortcut conflict paths are the most important tests.
