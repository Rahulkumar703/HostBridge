# ADR-0002: Electron process model and security defaults

Status: Accepted (mandatory requirements)
Date: 2026-12-02
Requirements / decisions: SEC-01 to SEC-04, NFR-05

## Context
The renderer runs React and the LiveKit client; it must never reach privileged APIs directly. The requirement fixes `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.

## Decision
- Main process owns all privileged work; preload exposes **one method per IPC message** through `contextBridge`; renderer has no Node.
- Every IPC handler checks the sender frame origin and parses input with Zod schemas from `packages/shared`.
- Production UI served from a privileged custom scheme (working name `app://hostbridge`) for a stable, secure origin; dev server origin only when not packaged.
- Permissions: deny by default; allow only `media` and `display-capture` for the app origin.
- `backgroundThrottling: false` so audio is not interrupted while hidden.

## Alternatives considered
- `file://` for the UI: opaque origin makes sender validation and secure-context features awkward.
- Exposing `ipcRenderer` to the page: rejected by Electron's own guidance.
- Disabling the sandbox for convenience: forbidden by the requirements.

## Consequences
- Good: a compromised page can only call a small, validated surface.
- Cost: every new capability needs a typed channel and schema.

## Verify later
Custom scheme with `getUserMedia` and LiveKit (M1). Playwright Electron tests (experimental API) for the IPC and window behavior.
