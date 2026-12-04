# HostBridge: Acceptance Criteria

_Written 2026-12-02. The eight v1 criteria come from `requirement.md` §13 (original). The "Checks" under each are recommendations [R] that make them testable. Nothing has been run or verified yet._

**Rule:** a criterion is only "met" when there is execution evidence (test output, measurement, or a recorded manual run). Test layers: **U** unit, **I** integration, **E** end-to-end, **M** manual, **P** performance.

## 1. Version 1 acceptance criteria [O §13]

### AC-01: Group call across networks (FR-01, FR-02, FR-08)
Two or more users on different networks can join a room and hold an audio and video call.
- Checks: two users on different networks (for example Wi-Fi and mobile hotspot) join with a room code; both hear and see each other; leaving and rejoining works. [M, E]
- Evidence: recorded manual matrix run; E2E log for the local two-client case.
- **Status 2026-12-02: local part met.** Automated two-app E2E (real LiveKit, synthetic media) and a manual call between two windows with real camera and microphone on this PC (reported by you: all manual checks passed). **Not yet tested:** different networks (needs the internet test: VM, domain, TLS).

### AC-02: Simultaneous screen shares (FR-03)
At least two users can share screens at the same time and viewers can pick which to watch.
- Checks: two sharers publish at once; a third viewer sees both available, picks one, then switches; unwatched shares are not decoded. [E, M, P]
- Evidence: test output plus decode/bandwidth measurement showing the unwatched share is paused.

### AC-03: Capture exclusion (FR-04)
With content protection on, the app window does not appear in another person's view of the shared screen.
- Checks: on a fresh install the setting is on by default (D-04). With the setting on, share the screen while the app window is on top; the viewer sees no app window. Repeat with the setting off to confirm the window is visible. Tested on Windows 10 2004+ and Windows 11, with the app's own share and at least one third-party capture tool (R-06, Q-18). [M]
- Evidence: dated screenshots or recordings per Windows version and capture method.

### AC-04: Mic shared with other apps (FR-05)
Other apps can use the mic during a call.
- Checks: during a call, a second app records from the same mic at the same time; both work. The app never requests exclusive mode. [M, I]
- Evidence: manual test notes naming the other app; code review that no exclusive mode is requested.
- **Status 2026-12-02: met on this PC** (manual check with Windows Voice Recorder during a call; reported by you: all passed). Tested with one other app and one microphone only.

### AC-05: Window behavior (FR-06, FR-07, FR-09, FR-10)
Shortcuts move, resize, hide and show the window; the app is absent from the taskbar and tray; it opens from the Start Menu.
- Checks: each shortcut works; the window is not in the taskbar and there is no tray icon; a second launch focuses the existing window; closing ends the app; the same key hides and restores the window (D-03) and can be remapped; a hidden window can always be recovered by that key or the Start Menu; a shortcut conflict is reported. [E, M]
- Evidence: E2E (Playwright, Electron mode) results and a manual run on a clean install.

### AC-06: Resource budgets (NFR-01 to NFR-07)
All budgets in §5 are met, or deviations are recorded and accepted.
- Checks: measure the four scenarios in `requirement.md` §5.1 and the network targets in §5.2; a 2-hour soak test with memory growth ≤ 10%. [P]
- Evidence: measurement table per release (tool, hardware, numbers); any deviation listed with your explicit acceptance.

### AC-07: Security checklist (SEC-01 to SEC-14, PRIV-01 to PRIV-05)
No critical issues from the security checklist in §7.
- Checks: security-auditor review of Electron settings, IPC validation, tokens and storage, API protections, dependency audit. [U, I, M]
- Evidence: written review with findings and fixes; audit command output. "No critical issues" means none open at release.

### AC-08: Clean-machine install (NFR-10, NFR-11)
The signed-off installer runs on a clean Windows 10 and a clean Windows 11 machine.
- Checks: install, launch from the Start Menu, make a call, uninstall; on both systems. "Signed-off" is read here as your own sign-off; code signing is open (Q-11). [M]
- Evidence: manual run record per machine.

## 2. Additional behavior criteria [R]

Proposed to make original requirements testable. They need your approval to become requirements.

| ID | Requirement | Pass condition | Layer |
|---|---|---|---|
| AC-11 | FR-11 indicator | While mic, camera or share is active, an indicator is visible to the local user and one action stops it. The indicator is required only while the window is visible; none is required while it is hidden (D-02). | E, M |
| AC-12 | FR-12 reconnect | After the network is cut for a short time and restored, the call resumes with no restart and the UI shows the state. | E, M |
| AC-13 | FR-13 device change | Unplugging the active mic or camera switches to a default device or shows a clear message, without a crash. | M |
| AC-14 | FR-14 sleep/resume | After Windows sleep and resume, the call rejoins or ends cleanly with a clear message. | M |
| AC-15 | NFR-03 audio priority | Under a throttled network, audio stays intact while video quality drops first. | P, M |
| AC-16 | FR-15 crash recovery | After a forced renderer or main-process crash the app returns to a usable state. | E, M |
| AC-17 | Media cleanup | After leaving a call, no camera, mic or capture remains active (device LEDs off, no leftover tracks). **Met 2026-12-02 for camera and microphone** (automated check that no local track stays live, and your manual camera-light check); screen capture not built yet. | E, M |
| AC-18 | SEC-04 permissions | A permission request for anything other than mic, camera or display capture is denied. | U, E |
| AC-19 | FR-16 API failures | A failing API shows a clear error, retries with backoff, and stops retrying after a limit. | U, I |

## 2a. Results recorded 2026-12-04 (M3 and calls)

What has actually been run, by real apps unless noted. "You" means checked by hand on real hardware.

| Item | Result | Evidence |
|---|---|---|
| Single instance, reopen while hidden shows the running window (FR-07, F7) | Met, automated | Skeleton E2E starts the app a second time with the first hidden |
| Hide/show key, remappable (D-03, FR-06, FR-10) | Met in the dev and packaged build, registration checked by E2E; hand check by you on 2026-12-03 | Skeleton E2E, `shortcuts.test.ts` |
| Never in Alt+Tab or the taskbar (D-23) | Met | Style bits read back from the running packaged window |
| Own title bar: minimize, maximize or restore, close ends the app (D-24, FR-09) | Met, automated | Skeleton E2E clicks each button in the real window |
| Window keys, opacity keys, transparency slider (D-21, D-22, D-25) | Logic and registration checked; **not yet by you on a real desktop** | 21 unit tests, E2E registration, real-window opacity |
| App link only fills the join screen (D-10) | Met, automated; **not yet from a browser with the installed app** | 26 hostile-input cases, real-app E2E |
| Shortcuts registered again after sleep or unlock (FR-14 part) | Unit tests only; **not tried on real sleep** | `shortcuts.test.ts`, `window-keys.test.ts` |
| Call between two apps, both ways, over UDP, leave stops every track (AC-01 local, AC-04, AC-17) | Met, automated and by you 2026-12-02 | Call E2E on real LiveKit |
| Screen share up to 3 sharers, viewer chooses, 4th refused (D-11) | Met, automated; real screens by you still to do | Call E2E (4 instances) |
| Pin any person, participants sidebar (D-26) | Met, automated | Call E2E with two real apps |
| Installed build 0.3.1: icons, link, keys, click-through | **You confirmed everything works (2026-12-05)**; per-item hand checks not listed one by one | Hand check on your PC |
| Owner removes a person, ends the room (D-09) | Met, automated | Call E2E on real LiveKit |

Still open from section 2: AC-12 reconnect, AC-13 device unplug on real hardware, AC-14 sleep and resume of a call (M4), AC-15 throttled network, AC-16 crash recovery, AC-19 API failure retries.

## 3. Test scenarios to plan (from the setup brief)

Multiple participants; multiple concurrent screen shares; camera and mic permissions; device switching; network interruption; reconnection; application restart; Windows sleep and resume; multiple monitors; media stream cleanup; high CPU and memory conditions. Each will be mapped to an AC above in the test plan (Phase G/H).
