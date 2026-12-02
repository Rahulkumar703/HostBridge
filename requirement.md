# Requirements: Windows Desktop Calling App

**Working name:** CallApp (placeholder)
**Platform:** Windows 10 (version 2004+) and Windows 11, x64
**Stack:** Electron + React + TypeScript (desktop), Node.js + Hono on Vercel (API), LiveKit (media), Postgres on Neon (data)
**Status:** Draft v0.1, 2 Dec 2026

---

## 1. Purpose and scope

A lightweight Windows desktop app for voice calls, video calls and multi-person screen sharing, built for a small user base (under 100 registered users, low concurrency). It runs unobtrusively: it is launched from the Start Menu, can be hidden or shown by keyboard shortcut, and uses little CPU, memory and bandwidth.

### Assumptions (adjust if wrong)

| Item | Assumption |
|---|---|
| Registered users | < 100 |
| Concurrent users | Low (roughly up to 10 at once) |
| Participants per room | Up to 8 (design limit 10) |
| Simultaneous screen sharers per room | Up to 3 |
| Distribution | Private installer via GitHub Releases |
| Languages (UI) | English first |

### Out of scope (v1)

- macOS, Linux and mobile builds
- Call recording, chat history, file transfer
- Public sign-up at scale, payments
- Anything designed to evade proctoring, monitoring or anti-cheat software (see section 9)

---

## 2. Core features

### 2.1 Must have (v1)

| ID | Feature | Notes |
|---|---|---|
| F1 | Voice calls | 1:1 and group, Opus audio with DTX and FEC |
| F2 | Video calls | Camera on/off, simulcast, default 720p max |
| F3 | Multi-person screen share | Several people can share at once; viewers choose which to watch |
| F4 | Hide/show app window from screen capture | Window excluded from share via `setContentProtection(true)`; toggleable |
| F5 | Mic usable by other apps during calls | Shared-mode audio; never request exclusive mode |
| F6 | Global shortcuts | Move, resize, hide, show the window (user-configurable keys) |
| F7 | Low-profile presence | Not in taskbar or tray; opens from Start Menu; single instance |
| F8 | Accounts and rooms | Register/login, create/join room by code or link |

### 2.2 Later (v2)

| ID | Feature | Notes |
|---|---|---|
| F9 | Real-time speech-to-text | Local engine (sherpa-onnx streaming), run in a separate process, target delay under 1 s |
| F10 | In-app browser | `WebContentsView`; insert transcribed text into page fields via `webContents.insertText()` |
| F11 | Auto-update | `electron-updater` with GitHub Releases |

---

## 3. Overall structure

### 3.1 Architecture

```
┌──────────────────────────── Windows PC ────────────────────────────┐
│  Electron app                                                      │
│  ├─ Main process (Node): windows, shortcuts, IPC, updater          │
│  ├─ Preload (contextBridge): minimal, typed API                    │
│  ├─ Renderer (React): UI + livekit-client (WebRTC)                 │
│  └─ Utility process (v2): speech-to-text engine                    │
└───────────────┬───────────────────────────────┬────────────────────┘
                │ HTTPS (REST)                  │ WSS + UDP/TCP (media)
        ┌───────▼────────┐              ┌───────▼─────────┐
        │ API on Vercel  │              │ LiveKit server  │
        │ auth, rooms,   │──tokens────► │ (Cloud free tier│
        │ LiveKit tokens │              │ or self-hosted) │
        └───────┬────────┘              └─────────────────┘
                │
        ┌───────▼────────┐
        │ Postgres (Neon)│
        └────────────────┘
```

Vercel hosts only short-lived REST functions. It never carries media and never holds WebSocket connections.

### 3.2 Repository layout (pnpm workspaces)

```
callapp/
├─ apps/
│  ├─ desktop/            # Electron app (electron-vite)
│  │  ├─ src/main/        # window manager, shortcuts, tray-less lifecycle, IPC
│  │  ├─ src/preload/     # contextBridge API
│  │  └─ src/renderer/    # React UI, LiveKit client
│  └─ api/                # Hono API (deployed to Vercel)
│     ├─ src/routes/      # auth, rooms, token
│     └─ src/db/          # Drizzle schema + migrations
├─ packages/
│  └─ shared/             # Zod schemas and TypeScript types used by both apps
├─ docs/
├─ .github/workflows/     # CI: lint, test, build, release
└─ REQUIREMENTS.md
```

### 3.3 API surface (v1)

| Endpoint | Purpose |
|---|---|
| `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout` | Account and session handling |
| `POST /rooms` | Create room |
| `POST /rooms/:code/join` | Validate and return room info |
| `POST /rooms/:code/token` | Return short-lived LiveKit access token |
| `GET /me` | Current user profile |

### 3.4 Data model (minimum)

`users` (id, email, password_hash, display_name, created_at), `rooms` (id, code, owner_id, created_at, ended_at), `sessions` (id, user_id, refresh_token_hash, expires_at). No call content is stored.

---

## 4. Non-negotiables

1. **Audio is never worse than video.** Under bad network, video degrades first; audio stays intact.
2. **Security defaults are on:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. No exceptions for convenience.
3. **No media through Vercel.** Media only via the SFU.
4. **The app never takes exclusive control of the microphone.**
5. **Resource budgets (section 5) are checked before every release.** A build that misses them is not shipped.
6. **A visible indicator while mic, camera or screen share is active** (see section 9).
7. **No secrets in the repository or in the installer.** Server keys live only in Vercel and LiveKit environment settings.
8. **Window state is always recoverable.** If the window is hidden, the user can always bring it back with the Start Menu or a shortcut.

---

## 5. Efficiency and resource budgets

These are targets to validate by measurement (`app.getAppMetrics()`, `chrome://webrtc-internals`, Task Manager). Adjust after the first prototype.

### 5.1 Memory and CPU

| Scenario | Memory (all app processes) | CPU (average, mid-range laptop) |
|---|---|---|
| App open, idle, window hidden | ≤ 200 MB | < 1% |
| 1:1 audio call | ≤ 300 MB | < 5% |
| 1:1 video call (720p) | ≤ 500 MB | < 15% |
| Group call (8 people, 1 screen share viewed) | ≤ 700 MB | < 25% |

### 5.2 Network

| Stream | Target per direction |
|---|---|
| Audio (Opus, DTX on) | ≈ 24–32 kbps, near zero in silence |
| Camera video | Simulcast layers up to 720p, about 1–1.5 Mbps at top layer |
| Screen share | 5–15 fps, "detail" content hint, up to about 1.5 Mbps |
| Idle (signed in, no call) | Only periodic API calls, no persistent media connection |

### 5.3 How we achieve it

- LiveKit `adaptiveStream` and `dynacast` on; simulcast on for camera and screen.
- Only subscribe to video tracks that are visible; pause the rest.
- Pause rendering and decoding when the window is hidden (audio continues).
- Hardware video acceleration left on.
- One window only; lazy-load speech-to-text and the in-app browser; stop them when unused.
- Speech-to-text runs in its own utility process with VAD, so it does no work during silence.
- Short-lived caching of API results (TanStack Query); no polling loops.
- Keep dependencies lean; review bundle size at each release.

---

## 6. Stability and reliability

| Requirement | Detail |
|---|---|
| Reconnection | Automatic reconnect after network drop; UI shows state; call resumes without restart |
| Device changes | Handle mic, camera and speaker unplug/replug and default-device changes live |
| Crash handling | Main-process and renderer crashes recover to a usable state; crash reports (optional Sentry) contain no call content |
| Single instance | Second launch focuses the existing window |
| Sleep/resume | App rejoins or cleanly ends the call after sleep |
| Hidden window | `backgroundThrottling: false` so audio is not interrupted |
| Graceful degradation | Drop video, then lower resolution, before audio quality is affected |
| API failures | Clear errors, retries with backoff, no infinite loops |
| Updates | Update failure never blocks the app from starting |
| Soak test | 2-hour call with no memory growth beyond 10% |

---

## 7. Security

### 7.1 Desktop app

- Context isolation, sandbox, no Node in the renderer; preload exposes only a small, typed API.
- Validate every IPC message (Zod). Ignore messages from unexpected senders.
- Strict Content-Security-Policy; no remote code loading in the main UI.
- Deny all permission requests by default; allow only mic, camera and display capture for the app's own window.
- In-app browser (v2): separate session partition, no preload access to app APIs, navigation limited to user-entered addresses, no Node integration.
- Store tokens with `safeStorage`; never in plain files or `localStorage`.
- Signed update metadata; HTTPS only.

### 7.2 API

- HTTPS only. Passwords hashed with argon2. Short-lived access tokens (JWT, e.g. 15 minutes) plus rotating refresh tokens.
- LiveKit tokens: room-scoped, short expiry (e.g. 1 hour), minimal grants (publish/subscribe only for that room).
- Rate limiting on login, register and token endpoints.
- Input validation with Zod on every route; parameterized queries through Drizzle.
- CORS locked down; secrets only in environment variables.
- Basic audit trail (login, room create/join) without storing call content.

### 7.3 Privacy

- No recording, no server-side transcription. Speech-to-text is local.
- Transcripts stay on the device unless the user inserts them into a page.
- Collect the minimum personal data (email, display name).
- Dependency audit (`pnpm audit`) in CI.

---

## 8. Windows behavior requirements

| Requirement | Implementation |
|---|---|
| Opens from Start Menu | NSIS installer creates Start Menu shortcut |
| Not in taskbar | `skipTaskbar: true` |
| No tray icon | Do not create `Tray` |
| Global shortcuts | `globalShortcut` for move, resize, hide, show; user-configurable; conflict detection |
| Window excluded from capture | `win.setContentProtection(true)`; setting in UI; behavior verified on Windows 10 2004+ and Windows 11 |
| Mic shared with other apps | Standard shared-mode capture; test alongside another app |
| Close behavior | Closing ends the app; hide is a separate action |

---

## 9. Ethics and acceptable use

- Excluding the app window from screen capture is a privacy feature (for example keeping notes private while sharing a screen). It is **not** intended to evade exam proctoring, workplace monitoring, or anti-cheat systems, and the project will not add features for that purpose.
- While mic, camera or screen share is active, the app shows a clear indicator and the user can always see how to stop it.
- The app does not run hidden background capture of any kind.

---

## 10. Quality and test requirements

| Area | Requirement |
|---|---|
| Unit tests | Vitest for shared logic and API routes |
| E2E | Playwright (Electron mode) for login, join room, hide/show, shortcuts |
| Manual matrix | Windows 10 and 11, two networks (Wi-Fi, mobile hotspot), one low-end PC |
| Network tests | Throttle to poor connection; confirm audio priority and reconnection |
| Performance | Record budgets from section 5 for each release |
| Code quality | ESLint + Prettier + TypeScript strict mode in CI |

---

## 11. Delivery plan

| Milestone | Outcome |
|---|---|
| M1 | Electron + React skeleton, API with `/token`, 2-person audio/video call |
| M2 | Rooms, accounts, multi-person screen share |
| M3 | Window features: hide/show from capture, shortcuts, taskbar/tray behavior, single instance |
| M4 | Efficiency pass against section 5 budgets; stability tests |
| M5 | Installer, GitHub Releases, auto-update; private beta (under 20 users) |
| M6 (later) | Speech-to-text, then in-app browser |

---

## 12. Risks and open questions

| Risk or question | Mitigation or next step |
|---|---|
| Free-tier limits (LiveKit Cloud, Vercel, Neon) may be too small | Check current limits; self-hosting LiveKit on a free VM is the fallback |
| Vercel Hobby is for non-commercial use | Revisit hosting if the app becomes commercial |
| Unsigned installer shows SmartScreen warning | Document for testers; investigate signing options before wider release |
| Electron memory overhead vs. budgets | Measure early; if budgets are missed, trim features before considering a different shell |
| Screen-share picker behavior in Electron | Prototype `setDisplayMediaRequestHandler` in M2 |
| Content-protection behavior differs on older Windows builds | Test on Windows 10 2004+ and 11 |
| Speech-to-text accuracy vs. delay | Compare sherpa-onnx streaming and Whisper with VAD in v2 |
| Open: maximum room size and number of simultaneous sharers | Confirm assumptions in section 1 |
| Open: email verification and password reset needed in v1? | Decide before M2 |

---

## 13. Acceptance criteria for v1

1. Two or more users on different networks can join a room and hold an audio and video call.
2. At least two users can share screens at the same time and viewers can pick which to watch.
3. With content protection on, the app window does not appear in another person's view of the shared screen.
4. Other apps can use the mic during a call.
5. Shortcuts move, resize, hide and show the window; the app is absent from taskbar and tray and opens from the Start Menu.
6. All budgets in section 5 are met, or deviations are recorded and accepted.
7. No critical issues from the security checklist in section 7.
8. Signed-off installer runs on a clean Windows 10 and a clean Windows 11 machine.
