# Milestone M1 plan: first real call

_Written 2026-12-02. **Status: APPROVED by you on 2026-12-02 (including the Q-20 answer, decision D-13). Implementation in progress; see `docs/PROJECT_STATUS.md` for the current checkpoint.** Follows the `plan-feature` steps. Requirement source: `requirement.md` §11 ("M1: Electron + React skeleton, API with `/token`, 2-person audio/video call"), design in `docs/architecture/REALTIME_ARCHITECTURE.md`, ADR-0003, ADR-0005, ADR-0009._

## 0. Progress (2026-12-02)

| Checkpoint | State |
|---|---|
| A: API token accepted by real LiveKit | **Done**: 200 for a real token, 401 for a tampered one |
| B: two-window call | **Done**: automatically (two real app instances, fake media) and manually with real camera and mic (you reported all checks passed on 2026-12-02) |
| C: automated tests | **Done**: 168 unit tests; 6 skeleton E2E; 2 two-app call E2E |
| D: measurements and review | Measurements **done** (`docs/performance/2026-12-02-m1-first-measurements.md`); security review of M1 **done, findings fixed** (`docs/security/BASELINE_VERIFICATION.md` section 6); 192 unit tests after the fixes |

Changes to the plan while building: no "copy code" button (clipboard permission is denied by design; the code is selectable text); the UI follows your new design direction (D-14, `docs/development/DESIGN_SYSTEM.md`); the desktop gets the API address through a new validated `app:getConfig` channel; the new question Q-23 (which memory figure the budgets mean) came out of the measurements.

## 1. Goal and what it covers

Two copies of the desktop app on this PC join the same room code through the local LiveKit server and hold an audio and video call; the API issues the tokens. **Local only.**

| Requirement | M1 scope |
|---|---|
| FR-01, FR-02 | Voice and video, Opus with DTX/RED, simulcast, 720p max, `adaptiveStream` and `dynacast` |
| FR-05 | Shared-mode mic only (never exclusive); verified with a second app |
| FR-08 (token part) | `POST /rooms/:code/token` for guests (D-08) |
| FR-11 | Visible mic and camera state with a stop control, while the window is visible (D-02) |
| FR-12 (basics) | Show Connecting / Reconnecting / Disconnected; no automatic rejoin logic yet (M4) |
| FR-16 (basics) | Token request with timeout and a hard retry limit |
| SEC-09, SEC-14, SEC-02, SEC-03 | Room-scoped 15-minute token; media only via LiveKit; CSP extended with exact origins |

**Not in M1:** accounts, rooms table, owner controls, screen share, shortcuts, hide/show, app links, device switching UI, sleep/resume, internet testing, database, deployment.

## 2. Approach

**Join flow (simplified for M1):** a user types a display name and either enters a room code or presses "New room", which generates a code on the device (10 characters, ADR-0009 alphabet, secure random). The app asks the API for a token, connects to LiveKit, enables mic and camera. LiveKit creates the room when the first person joins. The real room model (creation by accounts, owner, expiry) is M2.

| # | Work package | Who | Main output |
|---|---|---|---|
| 0 | Prepare: start Docker Desktop, `pnpm services:up`; install two approved packages | main session (you approve the installs) | `livekit-server-sdk` 2.20.1 (API), `livekit-client` 2.25.0 (desktop) |
| 1 | Shared contracts | main session | `generateRoomCode()` (uniform, secure random), token request/response schemas, token lifetime constant; unit tests |
| 2 | API token route | `realtime-engineer`, reviewed by main | Config module (validated environment, fails fast, never logs secrets); `POST /rooms/:code/token`; identity `guest:<random>`; grants: join that room only, publish microphone and camera only, subscribe, **no data publishing**; 15-minute lifetime; CORS limited to the app origins; app built by a factory so tests can inject config; dev script reads `infrastructure/.env` with Node's `--env-file` |
| 3 | Desktop main process | `electron-engineer` | Build-time API and LiveKit origins; CSP `connect-src` with those exact origins (no wildcards); confirm camera/mic permission path on `app://`; test-only fake-media switch, disabled when packaged |
| 4 | Renderer: call session and UI | `realtime-engineer` (session logic) and `frontend-engineer` (screens) | Call session wrapper around the LiveKit `Room` with injectable factory; join screen (name, code field validated by the shared schema, "New room", copy code); call screen (tiles, local preview, mic/camera toggles that show state, Leave, connection banner); clear errors for permission denied, no device, mic lost (Q-20), token failure; full track cleanup on leave |
| 5 | Tests | `qa-performance-engineer` | See section 5 |
| 6 | Measure and verify | `qa-performance-engineer` via `/performance-audit` | 1:1 audio and 1:1 video numbers against the budgets; the M1 "verify" items (section 6) |
| 7 | Review and docs | `/security-audit`, main session | Security review of token route, CSP and permissions; update REALTIME doc, FEATURE_MATRIX, status and handover |

**Checkpoints** (I report and stop if a decision is needed): (A) after 1+2: the API issues a token that real LiveKit accepts. (B) after 3+4: a manual call between two app windows on this PC. (C) after 5: automated two-client test passes. (D) after 6+7: measurements and review done.

## 3. Dependencies and external needs

- **New packages (already approved at these exact pins; installed only with your go-ahead at the time):** `livekit-server-sdk` 2.20.1, `livekit-client` 2.25.0. Nothing else is needed; the API reads its secrets from environment variables.
- **Docker Desktop** must be running with `pnpm services:up` (Postgres is not used by M1; LiveKit is).
- **No external accounts, no money, no deployment.** The token route has no rate limit in M1 (the Postgres-backed limiter is M2), so **it must not be exposed to the internet or deployed before M2**.

## 4. Risks and open questions

| Risk or question | Plan |
|---|---|
| Q-20 (exclusive mic): recommended answer is "never request exclusive mode; show a clear message if another app takes the mic" | Built in as described; confirm below |
| Q-13 (free-tier limits) and Q-16 (TURN, firewalls) | **Do not block M1** (local only). Needed before the first internet test; I will raise them again then |
| Chromium fake-camera switches may not pass through Playwright's launch | Fallback: set them in the main process behind an environment variable that is ignored when packaged |
| Media may fall back from UDP to TCP through Docker Desktop on Windows | The E2E test asserts UDP is used. If it is not, we investigate before M2 (possible change to the local Docker setup) |
| `getUserMedia` and WebSocket under the `app://` origin and CSP are untested | First thing tried at checkpoint B; if it fails the origin design (ADR-0002) is revisited |
| LiveKit client option names and defaults may differ from my notes | Verified against the docs for 2.25.0 while coding; any difference goes into the architecture doc |
| The unauthenticated token route is abusable | Local only until M2 (see section 3) |
| Playwright's Electron support is experimental | Keep the call test small; also do a manual call |
| Fake media gives synthetic video, so CPU and memory numbers are a rough lower bound | Also measure once with the real camera and mic on this PC |
| A self-test with a real mic on one PC causes echo | Use headphones for manual checks |

## 5. Test plan (smallest useful set)

| Layer | What |
|---|---|
| Unit, shared | Room code length, alphabet and distribution sanity; schemas accept and reject correctly |
| Unit, API | Valid request returns a token that verifies with the SDK, with the right room, identity prefix, lifetime at most 15 minutes, publish sources exactly microphone and camera, data publishing off; bad code or name returns 400 with a generic message; missing configuration fails fast without printing secrets; CORS allows only the app origins; responses never contain the secret |
| Unit, main | CSP contains the exact API and LiveKit origins and nothing broader; existing security tests still pass |
| Unit, renderer | Fake `Room`: connect options include `adaptiveStream` and `dynacast` and 720p; leave stops and detaches every track; state follows Reconnecting/Reconnected/Disconnected; token failure retries at most the limit; error messages for denied permission, no device, lost mic |
| E2E (new `test:e2e:call`, needs services up) | Two app instances (separate user-data folders, fake media): both join one code; each shows two tiles; remote video has real dimensions and audio bytes grow; the connection uses UDP; the page's SDP offers Opus with in-band FEC; Leave ends all local tracks and the other side sees the participant leave; no CSP violations in the console |
| Manual | Real camera and mic call between two windows (headphones); a second app (for example a voice recorder) uses the mic during the call (AC-04) |

## 6. "Verify in M1" items from the architecture docs

Opus in-band FEC and RED visible in the SDP; media over UDP via Docker Desktop; `livekit-client` 2.25.0 with server v1.13.11 works; `getUserMedia` on `app://`. Already verified while planning: LiveKit's `room:` config section has `auto_create`, `empty_timeout`, `departure_timeout` and `max_participants` (sample config); whether `auto_create: false` blocks recreation by an old token is tested in M2.

## 7. Acceptance criteria for M1

1. Two app instances on this PC complete a call with audio and video through the local server (automated, and once manually with real devices). Cross-network testing (AC-01 in full) waits for the internet test.
2. Tokens: room-scoped, at most 15 minutes, only microphone and camera publishing, no data publishing, verified by tests.
3. Leaving a call leaves no camera, mic or track active (AC-17).
4. A second app can use the mic during the call (AC-04, manual).
5. First measured numbers for 1:1 audio and 1:1 video are recorded in `docs/performance/` with hardware and method; deviations from the budgets are listed, not hidden.
6. Type check, lint, format, unit tests, build and the existing E2E stay green; audit stays clean at high.
7. `/security-audit` on the M1 changes returns no open high findings.

## 8. What I need from you

- **Now:** approve this plan (or tell me what to change) and confirm the Q-20 answer.
- **At work package 0:** approve the two package installs.
- **During manual checks:** a few minutes to run a real call between two windows with your camera, mic and headphones.
- Docker Desktop running while I work.
