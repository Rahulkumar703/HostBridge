# HostBridge: Feature Matrix and Traceability

_Written 2026-12-02. Source: `requirement.md` v0.1. IDs are defined in `PRODUCT_REQUIREMENTS.md`._

Columns **Architecture**, **Tasks** and **Tests** are filled in as later phases produce them. Phase D design for every requirement ID is mapped in `docs/architecture/SYSTEM_ARCHITECTURE.md` section 8 (the Architecture column below still says TBD and will be updated when the design is approved). `TBD` means not created yet. **Status column refreshed 2026-12-04** from the code and the test runs (run results: `docs/planning/PROGRESS_2026-12-04.md`). Architecture and Tasks columns for FR-03 onward are still `TBD` where not filled.

## 1. Functional features

| ID | Feature | Original ID | Version | Milestone (§11) | Depends on | Architecture / ADR | Tasks | Tests | Status |
|---|---|---|---|---|---|---|---|---|---|
| FR-01 | Voice calls | F1 | v1 | M1 | FR-08 (token) | `REALTIME_ARCHITECTURE.md` §3, ADR-0003 | `docs/planning/M1_PLAN.md` | `e2e-call/call.spec.ts`, `callSession.test.ts` | **Done** (M1; real devices checked by you 2026-12-02; call E2E on real LiveKit). Cross-network not tested |
| FR-02 | Video calls | F2 | v1 | M1 | FR-01 | `REALTIME_ARCHITECTURE.md` §4 | `docs/planning/M1_PLAN.md` | `e2e-call/call.spec.ts` | **Done** (same as FR-01; simulcast and 720p default in place) |
| FR-03 | Multi-person screen share | F3 | v1 | M2 | FR-01, FR-02, FR-08 | TBD | TBD | TBD | **Built and tested** (M2b: up to 3 sharers, viewer chooses, 4th refused; E2E with 4 apps). Real screens between two PCs not yet checked by you |
| FR-04 | Hide app window from capture | F4 | v1 | M3 | FR-07 | TBD | TBD | TBD | **Built** (on by default, UI switch, header pill, packaged build checked). Real third-party capture tool not yet tested (Q-18) |
| FR-05 | Mic shared with other apps | F5 | v1 | M1 (design), M4 (verify) | FR-01 | TBD | TBD | TBD | **Checked by hand in M1** (Voice Recorder at the same time). Formal verify in M4 |
| FR-06 | Global shortcuts | F6 | v1 | M3 | FR-07, FR-10 | TBD | TBD | TBD | **Built** (hide/show, move to corner, preset sizes, nudge, opacity, in-app keys; remappable; re-registered after sleep). Real desktop and multi-monitor check pending |
| FR-07 | Low-profile presence (no taskbar/tray, single instance, Start Menu) | F7 | v1 | M3 | none | TBD | TBD | TBD | **Built** (no tray, no taskbar, tool window out of Alt+Tab, single instance). Start Menu launch needs a real install check |
| FR-08 | Accounts and rooms | F8 | v1 | M1 (token), M2 (rooms, accounts) | none | TBD | TBD | TBD | **Built and tested** (register, log in, refresh, log out, rooms, guests, owner controls, My rooms, join by code or link) |
| FR-09 | Close ends the app; hide is separate | §8 | v1 | M3 | FR-07 | TBD | TBD | TBD | **Built and tested** (close ends the app; E2E) |
| FR-10 | Window always recoverable | §4.8 | v1 | **Unassigned** (R-05) | FR-06, FR-07 | TBD | TBD | TBD | **Built** (keys only hide while registered; re-registered after sleep or unlock; second start restores). Real sleep not tried |
| FR-11 | Visible mic/camera/share indicator | §4.6, §9 | v1 | **Unassigned** (R-05) | FR-01, FR-02, FR-03 | TBD (D-02: indicator only while window is visible; ADR in Phase D) | TBD | TBD | **Built** (mic, camera and share states with a stop control each; capture pill), visible while the window is visible (D-02) |
| FR-12 | Automatic reconnect | §6 | v1 | M4 | FR-01 | TBD | TBD | TBD | **Partly:** the call shows a Reconnecting state from LiveKit; not tested with a cut network (M4) |
| FR-13 | Live device changes | §6 | v1 | M4 | FR-01, FR-02 | TBD | TBD | TBD | **Partly:** device pickers and resolution in Settings, unplug message in code and tests; real unplug not tried (M4) |
| FR-14 | Sleep/resume handling | §6 | v1 | M4 | FR-12 | TBD | TBD | TBD | **Partly:** shortcuts re-registered after sleep; rejoin or clean end of a call not built (M4) |
| FR-15 | Crash recovery | §6 | v1 | M4 | FR-07 | TBD | TBD | TBD | **Not started** (no crash handlers yet, M4) |
| FR-16 | API failure handling (retry with backoff) | §6 | v1 | M2 | FR-08 | TBD | TBD | TBD | **Partly:** the call-token request retries with backoff and a hard limit; other calls show a clear error without retry |
| FR-20 | Real-time speech-to-text | F9 | v2 | M6 | FR-01, FR-05 | TBD | TBD | TBD | Deferred (v2, M6) |
| FR-21 | In-app browser | F10 | v2 | M6 | FR-20 | TBD | TBD | TBD | Built (ADR-0033): browser with home page, captions over the website, full window, zoom, and sending subtitles to ChatGPT only (sent once on the real page) |
| FR-22 | Auto-update | F11 | v2 (but see M5) | M5 | Installer, Q-11 | ADR-0017 | `main/updater.ts` | `updater.test.ts` | **Built 2026-12-06** (unsigned, not tried on a real install) |

### Added after the original list (your decisions, all built, all tested unless noted)

Settings dialog (Audio, Video, Window, Privacy, Profile, My rooms, Room controls, Key mapping, About; D-18); custom dropdowns; device and resolution pickers; Meet-style layout with a dark and gold theme (D-18); floating call controls that hide when idle; lock view (hides the call buttons, notices, and the stage name labels and Pin button; the sidebar, chat input and owner controls ignore it); full-window button on every video; always on top (D-19); remappable keys (D-20) including move, size and opacity keys (D-21, D-25); window transparency slider (D-22); click-through window (D-29); never in Alt+Tab (D-23); own title bar (D-24); pin any person and one participants sidebar (D-26); two-tab share picker with Refresh (D-25, D-27); room code copy; right-click Cut, Copy, Paste; two icons (Task Manager picture on the exe, app icon for installer, Start Menu and in-app logo); ADR-0012 for the low-profile set (proposed). Not yet checked on real hardware by you: keys and opacity on a real desktop, the Start Menu icon after a real install.

## 2. Non-functional, security and privacy requirements

| ID | Topic | Source | Checked at | How it is verified |
|---|---|---|---|---|
| NFR-01 | Memory/CPU budgets | §5.1 | M4, every release | `app.getAppMetrics()`, Task Manager; recorded per release. **State:** measured for audio, video and 1 to 3 shares (`docs/performance/`); within budget in the last measurement; not re-measured after the 2026-12-04 UI changes |
| NFR-02 | Network targets | §5.2 | M4, every release | `chrome://webrtc-internals`, throttled network tests |
| NFR-03 | Audio priority over video | §4.1, §6 | M4 | Throttled network test, audio stays intact |
| NFR-04 | Efficiency techniques | §5.3 | M1-M4 | Code review and profiling. **State:** simulcast, adaptive stream, one window, lean dependencies in place; pausing decode while the window is hidden **not built yet** (M4) |
| NFR-05 | No audio interruption when hidden | §6 | M3 | E2E and manual test |
| NFR-06 | 2-hour soak test | §6 | M4 | Memory trend over 2 h, growth ≤ 10%. **Not run yet** |
| NFR-07 | Budgets gate releases | §4.5 | Every release | Release checklist |
| NFR-08 | Update failure never blocks start | §6 | M5 | E2E with a failing updater |
| NFR-09 | Crash reports hold no call content | §6 | M4 | Code review of reporter payload |
| NFR-10/11 | Windows 10 2004+ and 11 | header, §13.8 | M5 | Manual matrix on clean machines |
| SEC-01 to SEC-07 | Electron hardening | §7.1 | M1 onward | Config checks, IPC tests, `security-auditor` review |
| SEC-08 to SEC-13 | API security | §7.2 | M1-M2 | Unit and integration tests, review |
| SEC-14 | No media through Vercel | §4.3 | M1 | Architecture review, network capture |
| PRIV-01 to PRIV-05 | Privacy | §7.3, §9 | All | Review and manual test |

## 3. Milestone coverage (from §11)

| Milestone | Covers |
|---|---|
| M1 | FR-01, FR-02, token part of FR-08, FR-05 design, SEC-01 to SEC-05, SEC-14 |
| M2 | FR-08, FR-03, FR-16, SEC-08 to SEC-13 |
| M3 | FR-04, FR-06, FR-07, FR-09, NFR-05 |
| M4 | NFR-01 to NFR-07, NFR-09, FR-12 to FR-15, FR-05 verification |
| M5 | Installer, GitHub Releases, FR-22 (conflict with v2), NFR-08, NFR-10/11 |
| M6 | FR-20, FR-21 |
| **Unassigned** | FR-10, FR-11 (see R-05) |

## 4. Feature dependency overview

```mermaid
flowchart LR
  FR08[FR-08 Accounts and rooms] --> FR01[FR-01 Voice]
  FR01 --> FR02[FR-02 Video]
  FR01 --> FR03[FR-03 Multi screen share]
  FR02 --> FR03
  FR07[FR-07 Low-profile window] --> FR04[FR-04 Hide from capture]
  FR07 --> FR06[FR-06 Shortcuts]
  FR06 --> FR10[FR-10 Recoverable window]
  FR01 --> FR11[FR-11 Activity indicator]
  FR03 --> FR11
  FR01 --> FR12[FR-12 Reconnect]
  FR12 --> FR14[FR-14 Sleep and resume]
  FR01 --> FR20[FR-20 Speech to text]
  FR20 --> FR21[FR-21 In-app browser]
```
