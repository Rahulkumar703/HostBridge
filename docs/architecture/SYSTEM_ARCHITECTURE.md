# HostBridge: System Architecture

_Written 2026-12-02 (Phase D). **Status: PROPOSED design, nothing is implemented.** Product decisions D-01 to D-11 (`docs/product/OPEN_QUESTIONS.md`) are fixed inputs. Technology and versions: `TECHNOLOGY_SELECTION.md`. Details: `ELECTRON_ARCHITECTURE.md`, `REALTIME_ARCHITECTURE.md`, `SECURITY_ARCHITECTURE.md`, `DATA_ARCHITECTURE.md`, decisions in `decisions/`._

## 1. Goals and constraints that shape the design

- Small scale: under 100 users, about 10 online, 8 per room (limit 10), 3 simultaneous sharers (D-11).
- Low resource use and quiet presence: one window, no tray, no taskbar entry, toggle key (D-03, D-06).
- Media only through the SFU, never through the API host (SEC-14).
- Simple first: a modular monolith API and a single media server. No microservices.
- Self-hosted media server (D-07); managed Postgres.

## 2. System context

```mermaid
flowchart LR
  subgraph PC[Windows PC]
    APP[HostBridge desktop app]
  end
  API[HostBridge API - Hono]
  DB[(Postgres - Neon)]
  LK[LiveKit server - self-hosted VM]
  TURN[TURN over TLS - embedded in LiveKit]
  APP -- HTTPS REST --> API
  API -- SQL --> DB
  API -- server SDK: rooms and removal --> LK
  LK -- webhooks --> API
  APP -- WSS signaling --> LK
  APP -- WebRTC media UDP or TCP --> LK
  APP -. fallback .-> TURN
```

## 3. Components

| Component | Responsibility | Does not do |
|---|---|---|
| **Desktop app** (`apps/desktop`) | Window and shortcuts, capture and device access, call UI, LiveKit client, local settings | Hold server secrets; talk to the database |
| **API** (`apps/api`) | Accounts, guest sessions, rooms, LiveKit tokens, owner actions, audit, rate limits | Carry media or hold WebSocket connections |
| **LiveKit server** | Signaling, SFU forwarding, simulcast layers, TURN/STUN | Know about accounts (it trusts API-issued tokens) |
| **Postgres** | Users, refresh sessions, rooms, participants, audit events, rate-limit counters | Store call content |
| **Shared package** (`packages/shared`) | Zod schemas and TypeScript types used by both apps (API payloads, IPC contracts, constants) | Contain logic that needs Node or browser APIs |

There is no separate signaling service: LiveKit provides signaling (see ADR-0004).

## 4. Repository structure (proposed)

```
HostBridge/
├─ apps/
│  ├─ desktop/        Electron app: src/main, src/preload, src/renderer (electron-vite)
│  └─ api/            Hono API + Drizzle schema and migrations
├─ packages/
│  └─ shared/         Zod schemas, types, constants
├─ docs/              product, architecture (+ decisions), later: security, testing, performance, development, releases
├─ infrastructure/    added when the self-hosted LiveKit config (YAML, deploy notes) is written
├─ .claude/  CLAUDE.md  requirement.md  README.md  package.json  pnpm-workspace.yaml  pnpm-lock.yaml
```

Not created: `services/signaling` (LiveKit covers it), any other package or service (no justification yet). `infrastructure/` is created only when there is real content (LiveKit config for D-07).

## 5. Key flows

### 5.1 Create a room (registered user)

```mermaid
sequenceDiagram
  participant U as Desktop app
  participant A as API
  participant D as Postgres
  participant L as LiveKit
  U->>A: POST /rooms (access token)
  A->>D: insert room (owner, code, expires_at)
  A->>L: create room (max participants, empty timeout)
  A-->>U: room info + join code and link
```

### 5.2 Join by code or app link (account or guest)

```mermaid
sequenceDiagram
  participant U as Desktop app
  participant A as API
  participant D as Postgres
  U->>U: app link opens join screen with code filled in (no auto-join)
  U->>A: POST /rooms/:code/join (display name, or access token)
  A->>D: check room open, not full, not blocked, rate limits
  A-->>U: room info + short-lived join permission
  U->>A: POST /rooms/:code/token
  A->>D: record participant, audit event
  A-->>U: LiveKit token (room-scoped, 15 min)
  U->>U: connect to LiveKit
```

### 5.3 Screen share (several sharers)

```mermaid
sequenceDiagram
  participant S as Sharer app
  participant M as Sharer main process
  participant L as LiveKit
  participant V as Viewer app
  S->>M: list capture sources
  M-->>S: screens and windows (thumbnails)
  S->>M: select source (one-time, expires in seconds)
  S->>L: publish screen track (detail hint, limited fps)
  L-->>V: share is available (not auto-subscribed)
  V->>L: subscribe to chosen share only
```

### 5.4 Owner removes a participant or ends the room

```mermaid
sequenceDiagram
  participant O as Owner app
  participant A as API
  participant D as Postgres
  participant L as LiveKit
  O->>A: remove participant (access token)
  A->>D: check owner, record block and audit event
  A->>L: removeParticipant
  L-->>A: webhook participant_joined (if they try again)
  A->>L: remove again if blocked
```

Limits of this design are in `SECURITY_ARCHITECTURE.md` section 6 (self-hosted LiveKit has no token revocation).

### 5.5 Network loss

The LiveKit client reconnects by itself; the app shows the state. If the client gives up, the app requests a new token from the API (with backoff and a retry limit) and rejoins. See `REALTIME_ARCHITECTURE.md` section 7.

## 6. Cross-cutting decisions

| Topic | Decision | Where |
|---|---|---|
| Logging | API: JSON logs (pino), secrets redacted, no call content. Desktop: local rotating log file, no call content | ADR-0004, security doc |
| Configuration | Environment variables for secrets (API host, LiveKit keys); none in repo or installer. Desktop gets only public URLs at build time | security doc |
| Rate limiting | Postgres-backed counters (serverless functions share no memory) | `DATA_ARCHITECTURE.md` |
| Errors | One error shape in `packages/shared`; the app shows clear messages and retries with backoff and a limit (FR-16) | `ELECTRON_ARCHITECTURE.md` |
| Observability | Deferred: Sentry optional and off by default (Q-14) | `TECHNOLOGY_SELECTION.md` |
| Auto-update | Deferred (Q-10, Q-11); packaging built so it can be added | No ADR until decided |

## 7. Capacity view

Nothing heavy runs on the API. The load that matters is outbound media bandwidth at the LiveKit server. Rough estimate: about 29 Mbps typical and 92 Mbps worst case for a full 8-person room with 3 shares (`TECHNOLOGY_SELECTION.md` section 5). To be measured in M4 against the resource budgets (NFR-01, NFR-02).

## 8. Traceability: requirements to design

| Requirement | Design location |
|---|---|
| FR-01, FR-02 (voice, video) | `REALTIME_ARCHITECTURE.md` sections 3 to 5 |
| FR-03 (multi screen share) | `REALTIME_ARCHITECTURE.md` section 6; ADR-0008 |
| FR-04 (hide from capture) | `ELECTRON_ARCHITECTURE.md` section 5; ADR-0006 |
| FR-05 (mic shared) | `ELECTRON_ARCHITECTURE.md` section 8; `REALTIME_ARCHITECTURE.md` section 8 |
| FR-06, FR-07, FR-09, FR-10 (shortcuts, low profile, close, recovery) | `ELECTRON_ARCHITECTURE.md` sections 3 to 6; ADR-0006 |
| FR-08 (accounts, rooms, guests, owner) | `DATA_ARCHITECTURE.md`; `SECURITY_ARCHITECTURE.md`; ADR-0005, ADR-0009 |
| FR-11 (indicator) | `ELECTRON_ARCHITECTURE.md` section 7 (visible window only, D-02) |
| FR-12 to FR-14 (reconnect, devices, sleep) | `REALTIME_ARCHITECTURE.md` sections 7 and 8; `ELECTRON_ARCHITECTURE.md` section 9 |
| FR-15, FR-16 (crash, API failures) | `ELECTRON_ARCHITECTURE.md` section 9 |
| FR-22 (auto-update) | open items below |
| NFR-01 to NFR-07 | `REALTIME_ARCHITECTURE.md` section 9 |
| SEC-01 to SEC-14, PRIV-01 to PRIV-05 | `SECURITY_ARCHITECTURE.md` |
| Join link (D-10) | ADR-0007 |

## 9. Open items and unverified points

- **API hosting (Vercel or the same VM): not decided.** ADR-0010.
- **Room code length and expiry:** proposed in `DATA_ARCHITECTURE.md`, needs your approval.
- **Auto-update:** FR-22 timing (Q-10) and signing (Q-11) still open; no ADR until decided.
- **Self-hosted LiveKit cannot revoke tokens:** removal and ending are best-effort for a short window (ADR-0009).
- **To verify in the M1 prototype:** LiveKit `auto_create` room setting, Opus in-band FEC behavior, client and server version match, `app://` custom scheme with `getUserMedia`.
