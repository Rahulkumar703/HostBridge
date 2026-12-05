# ADR-0014: Three environments and the preprod test setup

Status: Accepted (built 2026-12-05; hosting for real use deferred, see ADR-0010)
Date: 2026-12-05
Requirements / decisions: D-12, ADR-0010, ADR-0011

## Context
Testing with other people needs a setup that is not the developer's local default, without deploying anywhere yet.

## Decision
`HOSTBRIDGE_ENV` selects `dev`, `preprod` or `prod`. dev uses local defaults. preprod is a private test setup: the LiveKit address must be set, and the API can run in Docker (`apps/api/Dockerfile`, `infrastructure/docker-compose.yml`) on the owner's PC with other people joining over Tailscale. prod requires `wss://`, allowed origins and a trusted proxy header. Per-environment env files (`.env.dev`, `.env.preprod`) load after `.env.local`. `pnpm services:up|stop|down|status|logs` (and `:preprod`) manage the containers.

## Alternatives considered
One mode with flags (too easy to ship a dev setup); real cloud deployment now (deferred by you).

## Consequences
Known gaps from the 2026-12-05 audit, tracked in `docs/planning/AUDIT_FIX_PLAN.md`: preprod currently reuses the dev secrets file; the API image runs source with dev dependencies (acceptable for private use, not for production); the desktop build mode must be explicit for preprod and prod installers.

## Verify later
A two-PC test over Tailscale; the API address seen behind Docker (rate-limit buckets).
