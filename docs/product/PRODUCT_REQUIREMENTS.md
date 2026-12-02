# HostBridge: Product Requirements

_Derived from `requirement.md` (draft v0.1, 2 Dec 2026). Written 2026-12-02. Nothing here is implemented yet._

`requirement.md` uses the placeholder name "CallApp". This document uses **HostBridge** (see Q-19).

## 1. How to read this document

Every item has a stable ID so it can be traced to architecture decisions, tasks and tests (see `FEATURE_MATRIX.md`).

| Tag | Meaning |
|---|---|
| **[O]** | Original requirement: stated in `requirement.md`. The Source column gives the section. |
| **[A]** | Assumption stated in `requirement.md` section 1 (to be confirmed). |
| **[R]** | Recommendation: added by the engineering analysis, **not** in the original. Needs your approval before it becomes a requirement. |

Related documents: `FEATURE_MATRIX.md` (traceability), `OPEN_QUESTIONS.md` (decisions needed), `ACCEPTANCE_CRITERIA.md` (how each requirement is judged done).

## 2. Product summary [O §1]

A lightweight Windows desktop app for voice calls, video calls and multi-person screen sharing, for a small user base. It runs unobtrusively: launched from the Start Menu, hidden or shown by keyboard shortcut, low CPU, memory and bandwidth.

## 3. Scale and scope assumptions [A §1]

| Item | Assumption |
|---|---|
| Registered users | Fewer than 100 |
| Concurrent users | Low, roughly up to 10 |
| Participants per room | Up to 8 (design limit 10) |
| Simultaneous screen sharers per room | Up to 3 |
| Distribution | Private installer via GitHub Releases |
| UI language | English first |

**Out of scope for v1 [O §1]:** macOS, Linux and mobile; call recording, chat history, file transfer; public sign-up at scale, payments; anything designed to evade proctoring, monitoring or anti-cheat software.

## 4. Functional requirements

### 4.1 Version 1

| ID | Requirement | Source | Type |
|---|---|---|---|
| FR-01 | Voice calls, 1:1 and group, using Opus audio with DTX and FEC | F1, §2.1 | O |
| FR-02 | Video calls: camera on/off, simulcast, default maximum 720p | F2, §2.1 | O |
| FR-03 | Multi-person screen share: several people share at once; each viewer chooses which share to watch | F3, §2.1 | O |
| FR-04 | Exclude the app window from screen capture using `setContentProtection(true)`; the user can toggle it in the UI | F4, §2.1, §8 | O |
| FR-05 | Mic stays usable by other apps during calls: shared-mode capture only, never exclusive | F5, §4.4, §8 | O |
| FR-06 | Global shortcuts to move, resize, hide and show the window; keys are user-configurable; conflicts are detected | F6, §8 | O |
| FR-07 | Low-profile presence: not in the taskbar, no tray icon, opens from the Start Menu, single instance (a second launch focuses the existing window) | F7, §6, §8 | O |
| FR-08 | Accounts and rooms: register, log in, refresh, log out; create a room; join by code or link; view own profile | F8, §3.3 | O |
| FR-09 | Closing the window ends the app; hiding is a separate action | §8 | O |
| FR-10 | Window state is always recoverable: if hidden, the user can bring it back via the Start Menu or a shortcut | §4.8 | O |
| FR-11 | A visible indicator while mic, camera or screen share is active, and the user can always see how to stop it | §4.6, §9 | O |
| FR-12 | Automatic reconnect after a network drop; UI shows the state; the call resumes without restarting the app | §6 | O |
| FR-13 | Mic, camera and speaker unplug/replug and default-device changes are handled live | §6 | O |
| FR-14 | After sleep/resume the app rejoins or cleanly ends the call | §6 | O |
| FR-15 | Main-process and renderer crashes recover to a usable state | §6 | O |
| FR-16 | API failures show clear errors and retry with backoff, with no infinite loops | §6 | O |

**Product-owner decisions (2026-12-02), which override the original wording where they differ:**
- **D-02:** no indicator is required while the window is hidden. FR-11 applies only while the window is visible. This departs from §4.6 and §9 ("the user can always see how to stop it"); the original file is unchanged. An earlier idea (D-01, indicator bar) was dropped.
- **D-03:** hiding and recovering the window use the **same key** (a toggle), user-remappable like the other window shortcuts. "Hide from view" (F6) is this toggle; "hide from capture" (F4) is a separate UI setting.
- **D-04:** "hide from capture" is on by default on first launch.
- **D-05:** the package manager is pnpm.
- **D-06:** no system tray and no taskbar entry.
- **D-07:** the media server is self-hosted (LiveKit assumed, to be validated in Phase C).
- **D-08:** guests may join a room by code or link without an account. This extends F8, which only mentions register and login.
- **D-09:** the room owner can remove participants and end the room for everyone (no other owner powers decided yet).
- **D-10:** join links are app links (custom link type) that open HostBridge with the code pre-filled; the code can also be typed or pasted.
- **D-11:** the scale assumptions in section 3 are confirmed: 8 participants per room (limit 10), 3 simultaneous sharers.

Full wording and consequences of each decision: `OPEN_QUESTIONS.md`, section "Resolved decisions".

### 4.2 Version 2 (later)

| ID | Requirement | Source | Type |
|---|---|---|---|
| FR-20 | Real-time speech-to-text using a local engine (sherpa-onnx streaming) in a separate process, delay under 1 second | F9, §2.2 | O |
| FR-21 | In-app browser (`WebContentsView`); transcribed text can be inserted into page fields via `webContents.insertText()` | F10, §2.2 | O |
| FR-22 | Auto-update using `electron-updater` with GitHub Releases | F11, §2.2 | O |

FR-22 is listed as v2 in §2.2 but milestone M5 (§11) builds auto-update for the private beta. See Q-10.

### 4.3 Minimum API surface and data [O §3.3, §3.4]

Endpoints: `POST /auth/register|login|refresh|logout`, `POST /rooms`, `POST /rooms/:code/join`, `POST /rooms/:code/token`, `GET /me`. Tables: `users`, `rooms`, `sessions`. No call content is stored. The design of these belongs in the architecture documents; they are listed here so the requirements stay complete.

## 5. Non-functional requirements

| ID | Requirement | Source | Type |
|---|---|---|---|
| NFR-01 | Resource budgets (all app processes, mid-range laptop): idle hidden window ≤ 200 MB and < 1% CPU; 1:1 audio ≤ 300 MB and < 5%; 1:1 video 720p ≤ 500 MB and < 15%; group of 8 with 1 screen share viewed ≤ 700 MB and < 25%. **Memory means private memory summed over all app processes (decision D-15).** | §5.1 | O |
| NFR-02 | Network targets per direction: audio about 24-32 kbps and near zero in silence; camera simulcast up to 720p, about 1-1.5 Mbps at the top layer; screen share 5-15 fps, "detail" hint, up to about 1.5 Mbps; idle has only periodic API calls | §5.2 | O |
| NFR-03 | Audio is never worse than video: under bad network, video degrades first (drop video, then lower resolution, before audio quality) | §4.1, §6 | O |
| NFR-04 | Efficiency techniques: adaptive stream and dynacast on; simulcast for camera and screen; subscribe only to visible video; pause render and decode when the window is hidden while audio continues; hardware video acceleration on; one window only; lazy-load speech-to-text and browser; no polling loops; lean dependencies | §5.3 | O |
| NFR-05 | Hidden window must not interrupt audio (`backgroundThrottling: false`) | §6 | O |
| NFR-06 | Soak test: a 2-hour call with no memory growth beyond 10% | §6 | O |
| NFR-07 | Budgets are checked before every release; a build that misses them is not shipped (or deviations are recorded and accepted) | §4.5, §13.6 | O |
| NFR-08 | An update failure never blocks the app from starting | §6 | O |
| NFR-09 | Crash reports (optional Sentry) contain no call content | §6 | O |
| NFR-10 | Supported platform: Windows 10 (2004+) and Windows 11, x64 | header, §8 | O |
| NFR-11 | The whole app meets the budgets above on a clean Windows 10 and a clean Windows 11 machine | §13.8 | O |

## 6. Security and privacy requirements

| ID | Requirement | Source | Type |
|---|---|---|---|
| SEC-01 | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, no exceptions | §4.2, §7.1 | O |
| SEC-02 | Preload exposes only a small typed API; every IPC message is validated (Zod) and messages from unexpected senders are ignored | §7.1 | O |
| SEC-03 | Strict Content-Security-Policy; no remote code loading in the main UI | §7.1 | O |
| SEC-04 | Deny all permission requests by default; allow only mic, camera and display capture for the app's own window | §7.1 | O |
| SEC-05 | Tokens stored with `safeStorage`, never in plain files or `localStorage` | §7.1 | O |
| SEC-06 | Signed update metadata; HTTPS only | §7.1 | O |
| SEC-07 | In-app browser (v2): separate session partition, no preload access to app APIs, navigation limited to user-entered addresses, no Node integration | §7.1 | O |
| SEC-08 | API over HTTPS only; argon2 password hashing; short-lived access JWT (e.g. 15 min) plus rotating refresh tokens | §7.2 | O |
| SEC-09 | LiveKit tokens: room-scoped, short expiry (e.g. 1 h), minimal grants for that room only | §7.2 | O |
| SEC-10 | Rate limiting on login, register and token endpoints | §7.2 | O |
| SEC-11 | Zod validation on every route; parameterized queries (Drizzle) | §7.2 | O |
| SEC-12 | CORS locked down; secrets only in environment variables; no secrets in the repository or installer | §4.7, §7.2 | O |
| SEC-13 | Basic audit trail (login, room create/join) without storing call content | §7.2 | O |
| SEC-14 | Media travels only via the SFU, never through the Vercel API | §4.3 | O |
| PRIV-01 | No recording and no server-side transcription; speech-to-text is local | §7.3 | O |
| PRIV-02 | Transcripts stay on the device unless the user inserts them into a page | §7.3 | O |
| PRIV-03 | Collect the minimum personal data (email, display name) | §7.3 | O |
| PRIV-04 | Dependency audit in CI (`pnpm audit`; package manager is pnpm, D-05) | §7.3 | O |
| PRIV-05 | Capture exclusion is a privacy feature, not for evading proctoring, monitoring or anti-cheat; no hidden background capture of any kind | §9 | O |

## 7. Constraints

| ID | Constraint | Source | Type |
|---|---|---|---|
| CON-01 | Proposed stack: Electron + React + TypeScript; Node.js + Hono on Vercel; LiveKit; Postgres on Neon; Drizzle; Zod; electron-vite. Proposed in the original; to be validated in Phase C | header, §3 | O |
| CON-02 | Vercel hosts only short-lived REST functions: no media, no WebSockets | §3.1 | O |
| CON-03 | Quality tooling in CI: Vitest, Playwright (Electron mode), ESLint, Prettier, TypeScript strict | §10 | O |
| CON-04 | Distribution: NSIS installer, Start Menu shortcut, GitHub Releases, private beta under 20 users | §8, §11 | O |

## 8. Dependencies between features (analysis)

- **FR-08 (accounts, rooms) → FR-01/02/03:** media needs a room and a token from the API first.
- **FR-03 (multi-share) → FR-01/02:** screen share runs on the same media connection. It also needs a screen-source picker in Electron (`setDisplayMediaRequestHandler`, flagged as a risk in §12).
- **FR-04 (capture exclusion) interacts with FR-03, FR-10, FR-11:** the same window is both excluded from capture and the place where the indicator and recovery controls live.
- **FR-06 (shortcuts) ↔ FR-10 ↔ FR-07:** with no taskbar and no tray, shortcuts and the Start Menu are the only ways back to a hidden window.
- **FR-11 (indicator) → FR-01/02/03 state, FR-04:** needs live media state, and must work when the window is hidden (Q-01).
- **FR-12/13/14 → media layer:** reconnect, device change and sleep/resume need the media layer to exist.
- **FR-20 → audio pipeline, utility process:** needs local mic access without taking exclusive control (FR-05). **FR-21** needs FR-20 for text insertion.
- **FR-22 → packaging and signing:** depends on the installer and a decision on code signing (Q-11).

## 9. Architectural challenges (identified, not decided)

1. **Simultaneous screen shares** are a bandwidth, decoding and layout problem. Budgets in §5.1 cover only one viewed share, while §1 allows three sharers (Q-17).
2. **"Hide" has two meanings** in `requirement.md`: hidden from capture (F4) and hidden from view (F6). They are separate, named behaviors (R-02, decided in D-03).
3. **Indicator vs hidden window:** FR-11 requires a visible indicator, but a hidden window cannot show one; "one window only" (§5.3) also limits solutions. Resolved by D-02: no indicator is required while hidden.
4. **Content protection reliability** differs across Windows builds (§12) and across capture methods; the success test for it is undefined (Q-18).
5. **Memory budget vs Electron overhead:** 200 MB idle may be missed; measure early (§12).
6. **Shared-mode mic:** another app opening the mic in exclusive mode can still take it. What we promise is only that we never request exclusive mode (Q-20).
7. **Join by link** needs a custom protocol (deep link) registered by the installer; not specified (Q-06).
8. **Serverless limits:** argon2 hashing and token issuing run in short-lived Vercel functions; cold starts and CPU limits must be checked.
9. **Free-tier limits** of LiveKit Cloud, Vercel and Neon may be too small (§12, Q-13).
10. **Window lifecycle with no taskbar or tray:** a lost window must be recoverable under every failure, including a shortcut conflict (FR-10).

## 10. Security and privacy implications

- **Capture exclusion + global hide + no taskbar/tray** is a combination that could be misused for hidden use. §9 states the intent; with D-02 there is no indicator while the window is hidden, so the product relies on the visible window state, Windows' own mic and camera in-use indicators, a one-key restore (D-03), and no hidden capture of any kind (PRIV-05).
- **Screen and camera capture** need explicit user action and consent each time, and the capture permission must be limited to the app's own window (SEC-04).
- **Tokens and refresh tokens** are the main attack target: `safeStorage` (SEC-05) and rotation (SEC-08).
- **LiveKit token issuance** is the authorization boundary for rooms (SEC-09, SEC-10); room codes are guessable if short, so code length and rate limits matter (Q-06).
- **Auto-update** is a code-delivery channel; unsigned installers and update metadata are a supply-chain risk (SEC-06, Q-11).
- **v2 in-app browser** loads remote content next to a speech-to-text feature that types into pages (SEC-07).

## 11. Recommendations [R] (not original; need approval)

| ID | Recommendation | Why |
|---|---|---|
| R-01 | Use the name HostBridge in all new docs and code; keep "CallApp" only in `requirement.md` | Placeholder name |
| R-02 | Split F4/F6 into two separate settings: "hide from capture" (content protection) and "hide from view" (show/hide window) | Same word, two behaviors |
| R-03 | Define how the FR-11 indicator works while the window is hidden before architecture is finalized | Direct conflict between FR-11, F6 and "one window only" |
| R-04 | Add a performance scenario with 3 shares viewed (and 3 sharers on the sender side) | Budgets cover only 1 viewed share |
| R-05 | Assign FR-11 (indicator) and FR-10 (recoverability) to a milestone | Neither appears in the §11 milestones |
| R-06 | Test capture exclusion with at least one third-party capture tool, not only with the app's own sharing | AC-03 is otherwise self-verifying |
| R-07 | Define minimal room roles (owner, participant) and what the owner may do | Not stated in the original; affects API and authorization |
| R-08 **(DECLINED for v1 on 2026-12-02; revisit later)** | Give room owners a "rotate code" or "lock room" action | Self-hosted LiveKit cannot revoke tokens and guests have no durable identity, so removing a guest is best-effort (`SECURITY_ARCHITECTURE.md` section 6) |
