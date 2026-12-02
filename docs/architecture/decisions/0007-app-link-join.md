# ADR-0007: Join links as app links

Status: Accepted (product decision D-10); the safety rules below are my proposal
Date: 2026-12-02
Requirements / decisions: FR-08, FR-07, D-10

## Context
"Join by code or link" (F8). You chose links that open the desktop app directly.

## Decision
- Custom link scheme (working name `hostbridge://join/<code>`), registered per user **at runtime** by the packaged app with `setAsDefaultProtocolClient` (electron-builder's `protocols` option is macOS only; corrected in Phase H). The registry entry must also be cleaned up on uninstall.
- Cold start: read the link from `process.argv`. Running app: read it from the `second-instance` command line (Electron's documented Windows pattern).
- **A link only opens the join screen with the code filled in.** It never joins, shares, or changes settings. The user presses Join.
- Strict parsing: one allowed action (`join`), code format validated, everything else ignored.

## Alternatives considered
- Code only (no scheme): simpler, fewer attack points; you chose links.
- A web page that redirects to the app: needs a website; not needed in v1.

## Consequences
- Good: one-click sharing of rooms.
- Risk: links are an input from outside the app; hence the "prefill only" rule and parser tests with hostile input.
- Not decided: how someone without the app gets it (outside v1 unless you say so).

## Verify later
Runtime registration and uninstall cleanup with a real NSIS install; behavior when the app is hidden (the link restores the window and shows the join screen).
