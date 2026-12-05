# ADR-0008: Screen share model

Status: Accepted (implemented: up to 3 sharers, viewers watch up to 2; confirmed 2026-12-05 audit)
Date: 2026-12-02
Requirements / decisions: FR-03, NFR-01, NFR-02, D-11, Q-08, Q-17

## Context
Several people share at once (3 sharers), viewers choose which to watch, and decode cost must stay within the CPU and memory budgets.

## Decision
- **One share per sharer**: a screen-share track published by that participant, separate from the camera.
- **Viewers connect with `autoSubscribe: false`**, subscribe to audio and needed cameras, and subscribe to a share only when the viewer picks it.
- **Cap shares viewed at once:** default 1, maximum 2, until measured (Q-17).
- **Capture settings:** 5 to 15 fps, "detail" content hint, about 1.5 Mbps, simulcast, per the requirement.
- **Source choice:** always through the app's own picker; main grants only a fresh one-time selection to `getDisplayMedia`. The app's own window is not offered. No system audio in v1 (Q-08).

## Alternatives considered
- Auto-subscribe to all shares: simple, but decode and bandwidth grow with each share.
- Mixed or composited shares on the server: needs extra services; not justified.

## Consequences
- Good: bandwidth and CPU scale with what a viewer actually watches.
- Cost: UI for choosing and switching shares; late-joiner handling must be tested.

## Verify later
SDK option names and defaults; budget with 2 shares viewed; multi-monitor behavior.
