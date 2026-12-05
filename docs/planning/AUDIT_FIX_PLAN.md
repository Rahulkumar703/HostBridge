# Audit fix plan, 2026-12-05

_Source: `docs/security/AUDIT_2026-12-05.md`. Status: **decisions made 2026-12-05, implementation started.** Rule: batches that touch the same files never run together; at most 3 agents at a time. Each batch ends with its own checks (format, lint, types, unit tests; E2E where noted)._

## Decisions made (2026-12-05)

- **A. Hosting:** deferred. For now everything runs on the owner's computer and others join over Tailscale. Later: API on Vercel, database on Neon, LiveKit on AWS (maybe). ADR-0010 stays; its LiveKit-on-VM part is to be revisited then. **Batch 6 is postponed.**
- **B. Guests:** guests can do everything a signed-in user can (audio, video, screen share). Current behavior kept; recorded in an ADR. The 3-sharer limit still applies to everyone.
- **C. Refresh token:** kept in the main process (decision by the assistant, as delegated).
- **D. Order:** testing basics first, deployment later (decision by the assistant, as delegated).

## Original options (for reference)

| # | Decision | Recommendation |
|---|---|---|
| A | Where does the API run for real use: Vercel + Neon (ADR-0010) or the same VM as LiveKit? | VM next to LiveKit (one box, no cold starts, Docker image already exists). Update ADR-0010 either way. |
| B | Can guests share their screen? | No: guests get microphone and camera only. Needs an ADR. |
| C | Keep refresh token out of the renderer (main process refreshes)? | Yes. It changes IPC and the API client. |
| D | Fix order: finish the private-testing basics first, or start internet deployment work (TURN, TLS)? | Basics first (batches 1 to 5); deployment (batch 6) after A is decided. |

No new dependencies are needed by any batch. TURN and TLS (batch 6) need infrastructure and a domain, so they stop for your approval.

## Batches

| Batch | Agent (model) | Work | Files (owner) | Verify |
|---|---|---|---|---|
| 1 Docs truth | main session (Sonnet) | Refresh `CLAUDE.md` Status, `DATA_ARCHITECTURE.md`, `PROJECT_STATUS.md` (close `auto_create`, `TRUSTED_PROXY_HEADER`); accept ADR-0004, -0005, -0008 or note differences; new ADR for the three environments and the preprod container; ADR for decision B. | `docs/**`, `CLAUDE.md` | format |
| 2 Tests for the untested | qa-performance-engineer (Sonnet) | `security.test.ts` (permission handler), `ipc.test.ts` (malformed payloads per handler), preload exposure test against `packages/shared`, `window.ts` and `app-protocol.ts` tests; fake-timer tests for token and API client backoff, 401 and expiry; coverage run configured. Runs **before** code changes so the fixes are protected. | new `*.test.ts` only | unit tests |
| 3 Realtime fixes | realtime-engineer (Sonnet) | Bounded rejoin with fresh token after a failed reconnect (3 tries, backoff); token-time share race closed (check again on join and make the webhook limit idempotent with retry); expiry restore on join; unplug listener cleanup; map LiveKit "full" to the room-full message; guest share grants per decision B. | `renderer/src/realtime/*`, `apps/api` rooms, webhook, gateway | unit, API integration, call E2E (reconnect, share-multi) |
| 4 Electron and security fixes | electron-engineer (Sonnet) | Refresh in main, return only access token (decision C); redact tokens by key name and long base64url runs; re-clamp window on display change and at start; retry re-registration, click-through off on lock and suspend, opacity floor in recovery; async logger with in-memory size and default `info` when packaged; uninstall removes the data folder; build modes `pack:win:preprod` and `pack:win:prod`, release check refuses a dev installer. | `apps/desktop/src/main`, preload, `packages/shared/src/ipc.ts`, `apps/desktop/package.json`, installer files | unit, skeleton E2E, packaged E2E |
| 5 UI fixes | frontend-engineer (Sonnet) | Shared dialog hook (focus trap, return focus, Escape); tab arrow keys; memoize tiles; lazy-load Settings, picker, owner panel, key mapping; stop video decode for off-screen or hidden tiles; tokens for radii and colours; 640x420 screenshot check in the real app. | `renderer/src/components/*`, `App.tsx` | unit, call E2E, real screenshots |
| 6 Deployment readiness (after A) | architect (Opus) designs, then electron/realtime engineers build | Production LiveKit config (domain, TLS, TURN on 443, external IP, webhook URL setting), build API to JS with production dependencies and pinned image, own env file per environment, migration runbook, Postgres backup note. **Stops for approval** (infrastructure, cost). | `infrastructure/**`, `apps/api/Dockerfile`, docs | dry run locally, preprod over Tailscale |
| 7 Proof | qa-performance-engineer (Sonnet) | Failure E2E (renderer crash, device change, API down), 8 participants with 3 sharers measurement, 2-hour soak, CI job for Linux (Postgres + LiveKit) and the call E2E; manual check lists for M2 and M3. CI needs a GitHub remote (your decision). | tests, `.github`, docs | real runs |
| 8 Final review | security-auditor (Opus) | Re-audit batches 3 and 4 and the new IPC. | read-only | report |

## Order and parallelism

1. Batches 1 and 2 together (different files).
2. Batches 3, 4, 5 together after 2 (different file sets; batch 4 and 3 both touch `packages/shared` only if IPC types change, so batch 4 owns that file and batch 3 asks for changes through me).
3. Batch 8 on 3 and 4. Then batch 7 and, once A is decided, batch 6.

## Risks

- Batch 4 changes the sign-in flow (refresh in main): the real-LiveKit owner and call E2E must pass before it is called done.
- Batch 3 touches the room lifecycle: run the API integration tests against real Postgres and LiveKit.
- Not covered by any batch, still yours: real-hardware M3 checks, real install of 0.3.2, ADR-0012 sign-off, capture-default reconfirmation.

## Definition of done per batch

Meets its audit finding, tests run with real output, lint and types clean, security-relevant changes reviewed (batch 8), docs and status updated. Commit only when you ask.
