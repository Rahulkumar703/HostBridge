# Milestone M2 plan: accounts, rooms, owner controls, screen share

_Written 2026-12-02. **Status: APPROVED by you on 2026-12-02 (decision D-16, including my answers to Q-08, Q-09 and Q-15). Q-24 answered: open registration (D-17), with account and room caps as safeguards. Work started; progress will appear in `docs/PROJECT_STATUS.md`.** Follows the `plan-feature` steps. Source: `requirement.md` §11 ("M2: Rooms, accounts, multi-person screen share") and your decisions D-02 to D-15. Design: `docs/architecture/` (DATA_ARCHITECTURE, SECURITY_ARCHITECTURE, REALTIME_ARCHITECTURE section 6), ADR-0005, ADR-0008, ADR-0009. Local only, as M1 was; the internet test is a separate step (section 9)._

## 1. Goal and what it covers

M2 turns the M1 demo into the real product flow, in two stages with a stop between them:

- **M2a: accounts, rooms and owner controls.** People register and sign in. Only an account can create a room. Guests join with a name and the code (D-08). The owner can remove a participant and end the room (D-09). A database stores users, sessions, rooms, joins and an audit trail. A rate limiter protects every public route.
- **M2b: screen share.** Up to 3 people share at once; each viewer chooses which share to watch (ADR-0008).

| Requirement | Covered by |
|---|---|
| FR-08 | Register, log in, refresh, log out, `GET /me`, create room, join by code |
| FR-03 | M2b |
| FR-16 | Token and API calls already retry with a limit; extended to the new routes |
| SEC-08 | Argon2id passwords, 15-minute access token, rotating refresh token with reuse detection |
| SEC-09, SEC-10, SEC-11, SEC-13 | Room tokens only for open, non-full, non-blocked rooms; Postgres-backed rate limits; Zod everywhere; audit events |
| SEC-05 | Refresh token stored with `safeStorage` (async API) through new validated IPC channels |
| D-09, ADR-0009 | Remove and end enforced on the server; LiveKit webhook re-checks re-joins |
| D-11 | 8 per room (limit 10), 3 sharers |

**Not in M2:** shortcuts and hide/show (M3), efficiency pass and soak test (M4), installer and updates (M5), email verification and password reset (Q-09), app links (M3), the internet deployment (section 9).

## 2. Work packages

### Stage M2a

| # | Package | Who | Output |
|---|---|---|---|
| 1 | **Database foundation** | main session | Install `drizzle-orm`, `drizzle-kit`, `pg`, `@types/pg`; schema from `DATA_ARCHITECTURE.md` (`users`, `refresh_sessions`, `rooms`, `room_participants`, `audit_events`, `rate_limits`); first migration generated and committed as SQL; **you approve running it** against the local Docker database; `setup:env` also creates a database URL and a random signing secret for the API |
| 2 | **Config, logging** | main session | Config gains the database URL and the signing secret; `pino` JSON logs with redaction (no tokens, passwords, codes in logs); the "unlimited tokens" startup guard is replaced by the real rate limiter in package 3 |
| 3 | **Rate limiter** | `realtime-engineer` with main session | Fixed-window counters in Postgres (serverless functions share no memory) on register, login, refresh, join and token; keys by network address and by target; old windows deleted; clear 429 answers; tested with real Postgres |
| 4 | **Accounts and sessions** | main session; review by `security-auditor` | `POST /auth/register, login, refresh, logout`, `GET /me`; email lower-cased and unique; Argon2id (`@node-rs/argon2`); access token 15 min (`jose`, HS256, issuer and audience checked, algorithm allowlist); refresh token random, only its hash stored, rotated on every use, reuse of an old one revokes the whole family; generic sign-in errors with a dummy hash to even out timing; audit events |
| 5 | **Rooms** | `realtime-engineer` | `POST /rooms` (account only): code from the shared generator (collision retry), expiry 24 h; creates the LiveKit room with a participant limit of 8; `POST /rooms/:code/token` now checks the room exists, is open, not expired, not full, and the person is not blocked, then records the join and issues the 15-minute token with identity `user:` or `guest:`; the M1 "any code works" behavior disappears |
| 6 | **Owner controls and webhooks** | `realtime-engineer` | `POST /rooms/:code/remove` and `/end` (owner only, checked on the server); block by identity; `POST /webhooks/livekit` (signature verified on the raw body) removes a blocked person who re-joins and anyone joining an ended room; updates join and leave times; LiveKit dev config gets the webhook address (a container restart, which you approve) |
| 7 | **Desktop screens** | `electron-engineer` (IPC and secure storage), `frontend-engineer` (screens) | Sign in / register screens; signed-in home with **Create room** and **Join**; guests join without signing in; owner list of participants with **Remove** and **End room**; the person removed sees a clear message; sign out; new IPC channels `auth:saveRefreshToken`, `auth:loadRefreshToken`, `auth:clear` validated like the others; access token kept in memory only; all in the D-14 design |
| 8 | **Tests, review, docs** | `qa-performance-engineer`, `/security-audit` | Section 5 |

### Stage M2b

| # | Package | Who | Output |
|---|---|---|---|
| 9 | **Capture sources in the main process** | `electron-engineer` | `capture:listSources` (screens and windows with thumbnails; the app's own window left out), `capture:selectSource` (one-time selection that expires in about 10 seconds), the display-media handler grants **only** that selection, once, video only; schemas in `packages/shared`; unit tests for expiry and one-time use |
| 10 | **Sharing and watching** | `realtime-engineer` (session), `frontend-engineer` (picker and tiles) | Source picker in the app's own style; Share button, a clear "You are sharing" state and Stop; publish with the "detail" hint, 5 to 15 fps, about 1.5 Mbps; viewers connect with manual subscription: audio and cameras are subscribed, **a share is subscribed only when the viewer presses Watch**; default one share watched, at most two; the room token now also allows screen-share publishing |
| 11 | **Limit of 3 sharers** | `realtime-engineer` | The app blocks a fourth share in the UI; server enforcement through the webhook (revoke screen-share permission when 3 are active). **Not verified how LiveKit reacts; tested before relying on it** |
| 12 | **Tests, measurements, review, docs** | `qa-performance-engineer`, `/performance-audit`, `/security-audit` | Section 5; first numbers for 1, 2 and 3 shares (Q-17) |

**Checkpoints (I report and stop for your OK):** (A) database and migration run, accounts and sessions pass tests. (B) rooms, owner controls and webhooks work against real LiveKit. (C) M2a complete in the app, two-app E2E with an owner and a guest, security review of M2a done. (D) screen share works between two instances. (E) three clients, measurements and review done.

## 3. Dependencies and external needs

- **New packages (all already approved at these exact pins; installed only with your go-ahead when reached):** `drizzle-orm` 0.45.4, `drizzle-kit` 0.31.11, `pg` 8.23.1, `@types/pg` 8.23.1, `jose` 6.2.18, `@node-rs/argon2` 2.2.2, `pino` 10.4.0. Nothing else. (`@tanstack/react-query` stays out: not needed yet.)
- **You approve:** each install, running the first migration, and the LiveKit config change with a container restart.
- **Needs:** Docker Desktop running (Postgres and LiveKit). No accounts with outside services, no money, no deployment.
- **Security:** M2a adds the most sensitive code so far (passwords, sessions, tokens, owner powers). It gets an independent Opus review before it is called done, and again for M2b.

## 4. Decisions I need (my recommendations)

| # | Question | Recommendation |
|---|---|---|
| Q-08 | Screen share details | Screens and windows, **no system audio** in v1, **guests may share**, default 1 share watched (max 2), capture at most 1080p, 5 to 15 fps, about 1.5 Mbps |
| Q-09 | Email verification and password reset in v1? | **No.** They need an email service (cost and setup). A lost password is reset by you directly in the database for now (documented) |
| Q-15 | How long to keep audit events | **90 days**, cleaned up automatically |
| **Q-24 (new)** | **Who may register?** Registration is public by design of the API, and every room costs your server bandwidth | **An invite code**: one shared code you set in the server settings; registering needs it. Simple, no email. Without it anyone who finds the API can create accounts and rooms |

If you approve the plan I take the first three recommendations as your answers. **Q-24 adds a requirement that is not in `requirement.md`, so I will ask you about it on its own.**

## 5. Test plan

| Layer | What |
|---|---|
| Unit | Argon2 settings and verification; token creation and checks (expired, wrong algorithm, wrong audience, tampered); refresh rotation and reuse detection; rate-limit windows; room code collisions; owner-only checks; webhook signature required; capture selection expiry and one-time use; schemas |
| Integration (real Postgres in Docker, a separate test database) | Whole flows: register, log in, refresh, log out; create room; guest joins; room full at 9th person; expired and ended rooms; remove then re-join is refused; webhook removes a blocked re-joiner; audit rows written and no secrets in them; rate limits answer 429 |
| Desktop unit | Sign-in screens, refresh token stored and cleared through the bridge, owner list, error messages, picker, watch buttons and the viewed-share cap |
| E2E, two and three app instances on real LiveKit | Owner registers, creates a room; guest joins by code; owner removes the guest, who sees the message and is refused on retry; owner ends the room; screen share between two instances, each viewer choosing; three sharers and a refused fourth |
| Performance | 1, 2 and 3 shares: private memory and CPU against the budgets (D-15, Q-17), recorded in `docs/performance/` |
| Security | `/security-audit` after M2a and after M2b |
| Manual (yours, short) | Real screen share between two windows; check what the viewer sees; check the window is not visible in the shared screen (capture exclusion, AC-03 local part) |

## 6. Acceptance criteria for M2

1. An account can be created, used to sign in, refreshed and signed out; wrong passwords and tokens are refused with generic messages; reuse of an old refresh token revokes the session family.
2. Only an account creates rooms; guests join with the code; the 9th person is refused; expired and ended rooms are refused.
3. The owner can remove a person and end the room; a removed person cannot get back in with the same room (best-effort limit for a determined guest is documented, D-09).
4. Every public route is rate limited; every event in `SECURITY_ARCHITECTURE.md` section 6 is audited without secrets.
5. Two people can share screens at the same time and a viewer can pick which to watch (AC-02 local part); a third and a refused fourth are tested.
6. Capture goes only through the app's own picker and a one-time selection (checklist item closed); the shared window is excluded from capture by default (AC-03 local part).
7. Measurements for 1, 2 and 3 shares are recorded; deviations from the budgets are listed.
8. Type check, lint, format, unit, integration, both E2E suites, build and the audit stay green; independent security reviews return no open high findings.

## 7. Risks

| Risk | Plan |
|---|---|
| Argon2 native binary inside a Vercel function (later) | Runs locally now; verified at the deployment step |
| Rate limiting behind a proxy: the real client address | Local: socket address. Deployment: only the platform's trusted header; reviewed in M2c |
| LiveKit's reaction to the 3-sharer limit and to `auto_create: false` is unverified | Tested early in packages 6 and 11; the design changes if they behave differently |
| Webhooks from the container to the API on the host | `host.docker.internal`; tested in package 6 |
| Three Electron instances sharing screens is heavy on one PC | Measure honestly; use two instances plus fakes if needed; say so in the numbers |
| Guest removal is only best-effort (D-09) | Documented; owner can end the room and start a new one |
| Registration abuse (open registration, D-17) | Strict register rate limit; **cap on total accounts (default 100)**; cap of 3 open rooms per account and a daily room cap; audit trail; an invite code can be added later |
| Scope: M2 is large | Two stages, five checkpoints, a stop for your approval at A, C and E |

## 8. What I need from you

- **Now:** approve the plan (and the Q-08, Q-09, Q-15 recommendations), then I ask Q-24 on its own.
- **At package 1:** approve the installs and the first migration.
- **At package 6:** approve the LiveKit config change and container restart.
- **At checkpoints C and E:** a short manual check with real screens.
- Docker Desktop running while I work.

## 9. After M2: the internet test (not part of this plan)

Needs your decisions and accounts: a VM provider, a domain, TLS certificates, TURN, Neon and Vercel (ADR-0010), Q-13 and Q-16, deployment of the API with the rate limiter active. I will plan it separately.
