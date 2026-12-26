# HostBridge: Data Architecture

_Written 2026-12-02 (Phase D). **Design; the accounts, rooms, sessions and rate-limit tables are implemented (M2a, applied to local Postgres); the hosting on Neon is not built (deferred, ADR-0010).** Postgres on Neon with Drizzle (`TECHNOLOGY_SELECTION.md`). Migrations are created and run only with your approval. No call content is ever stored (requirement §3.4, PRIV-01)._

## 1. Why Postgres

Relational data with simple relations (users, rooms, sessions), strong constraints, transactions for refresh-token rotation, and a free managed tier that fits the scale (Neon free plan per its 2026 docs: 100 CU-hours, 1 GB storage). Alternative considered: Postgres on the same VM as LiveKit (no extra vendor, more operations).

## 2. Model

```mermaid
erDiagram
  users ||--o{ refresh_sessions : has
  users ||--o{ rooms : owns
  rooms ||--o{ room_participants : has
  users ||--o{ room_participants : "joins as"
  rooms ||--o{ audit_events : "context of"
  users ||--o{ audit_events : "actor"

  users {
    uuid id PK
    text email UK
    text password_hash
    text display_name
    timestamptz created_at
  }
  refresh_sessions {
    uuid id PK
    uuid user_id FK
    uuid family_id
    text token_hash UK
    timestamptz expires_at
    timestamptz revoked_at
    timestamptz created_at
  }
  rooms {
    uuid id PK
    text code UK
    uuid owner_id FK
    timestamptz created_at
    timestamptz expires_at
    timestamptz ended_at
    timestamptz owner_last_joined_at "null until the owner joins"
  }
  room_participants {
    uuid id PK
    uuid room_id FK
    uuid user_id FK "null for guests"
    text identity "user:uuid or guest:random"
    text display_name
    timestamptz joined_at
    timestamptz left_at
    timestamptz removed_at
  }
  audit_events {
    uuid id PK
    timestamptz at
    text event
    text actor_identity
    uuid room_id FK "optional"
    text ip_prefix "truncated or hashed"
  }
  rate_limits {
    text key PK
    timestamptz window_start PK
    int count
  }
```

Differences from the original minimum (`users`, `rooms`, `sessions`, requirement §3.4), all required by your decisions or by serverless limits:

| Change | Reason |
|---|---|
| `sessions` is named `refresh_sessions` and gains `family_id` and `revoked_at` | Rotating refresh tokens with reuse detection (SEC-08) |
| New `room_participants` | Guests (D-08) have no `users` row; owner removal (D-09) needs a record to block by identity |
| New `audit_events` | SEC-13 |
| New `rate_limits` | Serverless functions share no memory; counters must live somewhere shared (SEC-10). Postgres avoids a new vendor at this scale |

## 3. Rules per table

- **users:** email is unique and stored lowercase; display name is required. Password only as an Argon2 hash.
- **refresh_sessions:** only the **hash** of the token is stored. Each use creates a new row in the same `family_id` and revokes the old one; presenting a revoked token revokes the whole family.
- **rooms:** `code` is unique. **Proposal (needs your approval):** 10 characters from a 31-symbol alphabet without look-alike characters (about 49 bits), generated with a secure random source. A room expires **24 hours after creation**, or when the owner ends it, or 2 hours after the last participant leaves (whichever first). **Decision (2026-12-24, ADR-0009 addendum):** each time the owner joins, the 24 hours count from that join (`owner_last_joined_at`), never more than 7 days after creation. Codes are stored as text because the owner must be able to show them again; rooms are short-lived, so a leaked database exposes only live rooms (accepted trade-off).
- **room_participants:** one row per join. `identity` matches the LiveKit identity. A non-null `removed_at` blocks that identity for that room.
- **audit_events:** events `register`, `login`, `login_failed`, `room_create`, `room_join`, `room_leave`, `participant_remove`, `room_end`. No passwords, tokens or call content. IP is truncated (for example /24) or hashed. Retention period still open (Q-15; recommendation 90 days) with a periodic cleanup job.
- **rate_limits:** key such as `login:ip:<prefix>`, `join:code:<code>`; fixed windows; old windows deleted by the same cleanup job.

## 4. Access pattern and size

About 100 users, around 10 online, a handful of rooms per day: a few thousand rows per month at most. Neon's compute scales to zero after 5 minutes idle, so the first request after a quiet period is slower (cold start). The API uses `pg` (node-postgres) with a small pool and Neon's pooled connection string, and queries indexed columns (`email`, `code`, `token_hash`).

## 5. Migrations and environments

- Schema in `apps/api/src/db` (Drizzle); generated SQL migrations committed.
- The API in Docker and `pnpm dev:api` apply new migrations when they start (decision, ADR-0038). Creating a migration, and running one by hand, still needs your approval. The hosted production path (Vercel) never runs them automatically.
- **Local development uses a Postgres 18 container in Docker (D-12, ADR-0011)**, the same major version as Neon's default. The same migrations run against it. Production uses Neon; no production data in development; nothing connects to Neon from a developer machine unless you decide so.
- A Neon branch can serve staging later if needed.

## 6. Data on the device

| Data | Place | Protection |
|---|---|---|
| Settings (shortcut keys, capture exclusion, devices, window bounds) | JSON file in the user data folder | Validated on read; falls back to defaults |
| Refresh token | File in the user data folder | Encrypted with `safeStorage` (async API) |
| Logs | Rotating local files | No call content, no tokens |
| Guest id (optional) | Settings file | Random value; used only to reduce abuse |

Nothing from a call (audio, video, shares, transcripts in v2) is saved by default (PRIV-01, PRIV-02).

## 7. Open items

- Room code length and expiry (section 3): **approved by you on 2026-12-02**.
- Audit retention (Q-15).
- "Rotate code" or "lock room" (R-08) is declined for v1; if added later it needs a `locked_at` column or a code-rotation history.
