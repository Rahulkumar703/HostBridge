# ADR-0006: Single window, toggle key, no tray, capture exclusion on by default

Status: Accepted (product decisions D-02, D-03, D-04, D-06)
Date: 2026-12-02
Requirements / decisions: FR-04, FR-06, FR-07, FR-09, FR-10, FR-11, NFR-05, D-02, D-03, D-04, D-06

## Context
The app must be low-profile: no taskbar entry, no tray, opened from the Start Menu, hidden and shown by a key. Hiding must never strand the user.

## Decision
- **One window**, `skipTaskbar: true`, **no `Tray`**.
- **One remappable toggle key** hides and restores the window (D-03). The window may only be hidden while that key is successfully registered. Start Menu launch focuses the existing window (single instance).
- **No indicator is required while hidden** (D-02, a deliberate departure from the original wording of §4.6 and §9). While visible, the UI shows mic, camera and share state with stop controls.
- **Capture exclusion** (`setContentProtection`) is **on by default** (D-04), applied before the window is first shown, with a visible UI toggle.
- Closing the window quits the app; hide is separate (FR-09).

## Alternatives considered
- Tray icon as a second recovery path: rejected (D-06).
- A tiny indicator window or collapsed bar while hidden: considered and dropped (D-01, then D-02).
- Capture exclusion off by default: my recommendation; you chose on (D-04).

## Consequences
- Good: unobtrusive; simple recovery model.
- Risks: a key conflict could block hiding (the app then stays visible and reports it); less on-screen transparency while hidden; users' own screenshots skip the window while protection is on.
- The setup brief's tray item is not used for this project.

## Verify later
Behavior on Windows 10 2004+ and 11 with third-party capture tools (AC-03, Q-18); key defaults (Q-12).
