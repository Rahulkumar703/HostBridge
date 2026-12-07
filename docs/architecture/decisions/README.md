# Architecture Decision Records (ADRs)

One file per significant decision. **Status values:** *Accepted* = follows a product decision you made or a mandatory requirement; *Proposed* = my recommendation, waiting for your approval in Phase E; *Superseded*.

| ADR | Title | Status |
|---|---|---|
| [0001](0001-monorepo-pnpm-workspaces.md) | Monorepo with pnpm workspaces | Accepted (D-05) |
| [0002](0002-electron-process-model-and-security-defaults.md) | Electron process model and security defaults | Accepted (SEC-01 to SEC-04) |
| [0003](0003-livekit-self-hosted-sfu.md) | LiveKit, self-hosted, as the media server | Accepted (D-07; confirmed 2026-12-02) |
| [0004](0004-modular-monolith-api.md) | Modular monolith API on Hono, no signaling service | Accepted |
| [0005](0005-accounts-guests-and-token-model.md) | Accounts, guests and token model | Accepted (D-08) |
| [0006](0006-single-window-toggle-and-capture-exclusion.md) | Single window, toggle key, no tray, capture exclusion on | Accepted (D-02, D-03, D-04, D-06) |
| [0007](0007-app-link-join.md) | Join links as app links | Accepted (D-10) |
| [0008](0008-screen-share-model.md) | Screen share model | Accepted |
| [0009](0009-room-lifecycle-and-owner-controls.md) | Room lifecycle, owner controls and their limits | Accepted (D-09; code and expiry approved 2026-12-02) |
| [0010](0010-api-hosting-location.md) | Where the API runs | Accepted (Vercel first, 2026-12-02; hosting deferred 2026-12-05) |
| [0011](0011-local-development-with-docker.md) | Local development with Docker Compose | Accepted (D-12) |
| [0012](0012-low-profile-window-and-its-limits.md) | The low-profile window, and the limits that go with it | Accepted (2026-12-05; D-35) |
| [0013](0013-guest-permissions.md) | Guests have the same call permissions as signed-in users | Accepted (2026-12-05) |
| [0014](0014-environments-and-preprod.md) | Three environments and the preprod test setup | Accepted (2026-12-05) |
| [0015](0015-in-call-chat.md) | In-call chat over the LiveKit data channel | Accepted (2026-12-05) |
| [0021](0021-local-encrypted-subtitle-history.md) | Local encrypted subtitle history, and answers in the subtitle list | Accepted (user decisions 2026-12-07); built, not verified in the real app |

## Template

```
# ADR-NNNN: Title
Status: Proposed | Accepted | Superseded by ADR-XXXX
Date: YYYY-MM-DD
Requirements / decisions: IDs

## Context
## Decision
## Alternatives considered
## Consequences (good, bad, risks)
## Verify later
```
