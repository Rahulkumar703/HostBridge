# ADR-0001: Monorepo with pnpm workspaces

Status: Accepted (product decision D-05)
Date: 2026-12-02
Requirements / decisions: D-05, CON-03, PRIV-04

## Context
The desktop app and the API share types and validation schemas (IPC contracts, API payloads). You chose pnpm over npm (D-05).

## Decision
One repository with pnpm workspaces: `apps/desktop`, `apps/api`, `packages/shared`. Exact versions, committed `pnpm-lock.yaml`. No other package or service until a written reason exists. `services/signaling` is not created (ADR-0004).

## Alternatives considered
- Separate repositories: duplicates shared schemas and slows changes.
- npm workspaces: simpler to install here, but not your choice.

## Consequences
- Good: one place for contracts, one CI, easy refactors across app and API.
- Cost: pnpm must be installed (not on this PC yet; needs your approval) and its Windows install method with Node 24 is not yet verified.
- Risk: dependency install scripts; restrict them (verify the pnpm 12 setting).

## Verify later
Install method on Windows; workspace behavior with electron-builder packaging (hoisting settings).
