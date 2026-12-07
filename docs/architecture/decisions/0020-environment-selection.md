# ADR-0020: Choosing the API and LiveKit address from a fixed list

Status: Accepted (user decision 2026-12-06); backend built, dropdown UI is a later stage
Date: 2026-12-06
Relates to: ADR-0013 and ADR-0014 (environments and preprod), `docs/planning/M8_REALTIME_ANSWERS_PLAN.md` (stage 1b)

## Context
A build was tied to one environment's addresses. The user wants one app that can use the API and the LiveKit server of dev, preprod or prod, picked separately for each, without typing a URL.

## Decision
- `electron.vite.config.ts` reads `.env.dev`, `.env.preprod` and `.env.prod` (vite `loadEnv`, files git-ignored, may be missing or empty), validates each address with the same rules as at startup (prod: https/wss only) and bakes the list into the main bundle with `define` (`__HOSTBRIDGE_ENVIRONMENTS__`). Addresses only, no secrets. An empty or invalid value of another environment is "Not set" (listed, not selectable); the build's own environment must be valid (the build fails otherwise; `check-build-env.mjs` is unchanged).
- Default for both choices is the environment the build was made for.
- The choice is saved by id only (`dev`, `preprod`, `prod`) in `environment-selection.json` in the data folder (atomic write, Zod on read; an unknown, unset or "Not set" id falls back to the default). It is applied at the next start (`config.ts`), so a change needs a restart (`restartApp()`).
- Validation stays per target. The CSP `connect-src` contains exactly the chosen API and LiveKit origins, no wildcards. The check that the LiveKit address in tokens matches the configured origin is unchanged.
- IPC (all through `handle()`, sender and payload checked): `getEnvironmentState`, `setEnvironmentSelection({apiId, livekitId})` returning `{restartRequired: true}`, `restartApp`.

## Alternatives considered
- Free-text URL field: lets the page point the app anywhere; rejected.
- Switching at runtime: CSP, token checks and open connections all depend on the addresses; restart is simpler and safer.

## Consequences
- A tampered `environment-selection.json` can only select one of the baked addresses.
- Picking an API of another environment fails sign-in if that API does not accept this app's origin or secrets; the app shows the normal error.
- Bundles now contain the Tailscale and local addresses of every environment (not secret).
