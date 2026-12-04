# HostBridge: Security Architecture and Threat Model

_Written 2026-12-02 (Phase D). **PROPOSED design, nothing is implemented, nothing here has been tested or audited.** Requirement IDs refer to `docs/product/PRODUCT_REQUIREMENTS.md`._

## 1. Scope

Desktop app, API, LiveKit server and its VM, Postgres, the update channel (when added), and the dependency supply chain. Out of scope: user devices beyond the app, and the security of Neon, Vercel and the VM provider themselves.

## 2. Assets and trust boundaries

| Asset | Where it lives | Why it matters |
|---|---|---|
| User passwords | Argon2 hashes in Postgres | Account takeover |
| Refresh tokens | Hashed in Postgres; encrypted with `safeStorage` on the device | Long-lived access |
| Access tokens and LiveKit tokens | Memory only | Short-lived access to API and rooms |
| LiveKit API key and secret | API and LiveKit server environment only | Anyone with them can mint tokens |
| Live media (camera, mic, screen) | Between apps and the SFU, encrypted in transit | Privacy |
| Room codes | Postgres, shared by users | Whoever has a code can try to join |
| Installer and updates | GitHub Releases | Code delivery to all users |

```mermaid
flowchart LR
  subgraph Device[User device - trusted only as far as the OS]
    R[Renderer - untrusted UI code] -->|validated IPC| M[Main process]
  end
  Device -->|HTTPS, bearer tokens| API[API - validates everything]
  Device -->|WSS and WebRTC, room-scoped token| LK[LiveKit]
  API -->|SQL, parameterized| DB[(Postgres)]
  API -->|server SDK, secret key| LK
```

The renderer is treated as untrusted (a compromised page must not reach privileged APIs); the API trusts nothing from the client; LiveKit trusts only tokens signed by the API.

## 3. Threat model

| ID | Threat | Mitigation (requirement) |
|---|---|---|
| T1 | Script injection in the renderer used to abuse IPC | CSP, no remote code, no `innerHTML` with untrusted data, narrow IPC, sender and schema validation on every call (SEC-01 to SEC-03) |
| T2 | Malicious app link used to join, share or change settings | Link only opens the join screen with the code filled in; strict parser; never auto-acts (D-10, ADR-0007) |
| T3 | Guessing room codes | Long random codes, expiry, per-IP and per-code rate limits, generic errors (SEC-10) |
| T4 | Stolen refresh token | `safeStorage`, rotation with reuse detection, revoke on logout (SEC-05, SEC-08) |
| T5 | Disruptive guest in a room | Owner removes participants or ends the room (D-09); limits in section 6 |
| T6 | Spam or flood of joins and token requests | Postgres-backed rate limits, room size limit, short tokens (SEC-10) |
| T7 | Guest publishing unwanted media types | Token `canPublishSources` limited; `canPublishData` off |
| T8 | Rogue update or installer | HTTPS only, signed update metadata, pinned dependency, signing decision (SEC-06, Q-11) |
| T9 | Compromised dependency | Exact pins, committed lockfile, `pnpm audit` in CI, install-script restrictions (verify pnpm 12 setting), upgrade policy |
| T10 | Secret leak | Secrets in environment only, `.gitignore`, deny rules, safety hook, no secrets in the installer (SEC-12) |
| T11 | Injection into the database | Drizzle parameterized queries, Zod on every route (SEC-11) |
| T12 | Cross-site request issues | Bearer tokens in an `Authorization` header (no cookies), so classic CSRF does not apply; CORS locked to the app origin |
| T13 | Covert capture or misuse of hide features | No hidden capture, explicit user action for every capture, visible in-app state while the window is visible, no process impersonation (PRIV-05, D-02). The whole low-profile set and its limits: ADR-0012 |
| T14 | Log leaks | pino redaction, no tokens, passwords or call content in logs (NFR-09) |
| T15 | API outage or abuse | Rate limits, small functions, calls continue without the API |

## 4. Electron controls (SEC-01 to SEC-07)

| Control | Design |
|---|---|
| Isolation | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, no exceptions |
| Preload | One method per IPC message through `contextBridge`; no raw `ipcRenderer` |
| IPC validation | Check `senderFrame` main frame and **origin**; parse input with Zod; typed results |
| CSP and navigation | See `ELECTRON_ARCHITECTURE.md` section 2; `will-navigate` blocked; `setWindowOpenHandler` denies; external links `https:` only, user-initiated |
| Permissions | Deny by default; allow only `media` and `display-capture` for the app origin |
| Capture sources | One-time selection from the app's own picker; handler grants only that selection |
| Token storage | `safeStorage` async API (sync methods are removed in Electron 46) |
| Update | Not wired yet; when added: signed metadata, HTTPS, failure never blocks start |
| In-app browser (v2) | Separate session partition, no preload, navigation limited to user-entered addresses (SEC-07) |
| Dev vs production | Dev origin accepted only when the app is not packaged |

## 5. API and token controls (SEC-08 to SEC-13)

- **HTTPS only.** Passwords hashed with **Argon2** (`@node-rs/argon2`).
- **Access token:** JWT (`jose`), 15 minutes. **Refresh token:** random value, only a hash stored; **rotation on each use** with a token family so reuse of an old token revokes the whole family.
- **Guests:** no password and no refresh token. A guest gets a short-lived guest token bound to one room.
- **LiveKit token:** room-scoped, 15 minutes, minimal grants (`REALTIME_ARCHITECTURE.md` section 2). No admin grants for clients.
- **Validation:** Zod schema for every route's input and output. Generic error messages for sign-in and code checks (no account or room enumeration).
- **Rate limits:** login, register, join and token endpoints; keyed by IP and by target (account or code); counters in Postgres (`DATA_ARCHITECTURE.md`).
- **CORS:** only the app origin and the dev origin. CORS is not an access control for the API (non-browser clients ignore it); authorization is token-based.
- **Audit trail:** login, register, room create, join, leave, remove, end. No call content. IP stored truncated or hashed; retention in Q-15.
- **Secrets:** LiveKit key and secret and the JWT signing key exist only in the API and LiveKit server environments (Vercel project settings and the VM). Never in the repository, the installer or the desktop app.

## 6. Guests, removal and ending a room (D-08, D-09)

Facts that limit what the owner can enforce:

- **Self-hosted LiveKit cannot revoke tokens.** Token revocation on removal is documented as a LiveKit Cloud feature, and `removeParticipant` itself notes the person can re-join. The server also hands connected clients a refreshed token valid for at least 10 minutes, so a removed person may hold a usable token for a short time.
- **A guest has no durable identity.** A removed guest who asks the API for a new guest token gets a new identity.

What the design does about it:

1. **Removal:** the API checks the caller is the owner, records the block (by identity) and audit event, and calls LiveKit `removeParticipant`.
2. **Enforcement on re-join:** LiveKit sends a `participant_joined` webhook to the API; if the identity is blocked, the API removes it again at once (a few seconds of presence at worst).
3. **Ending a room:** the API marks the room ended (no new tokens), then calls LiveKit `deleteRoom`. A leftover token could recreate the LiveKit room unless automatic room creation can be turned off (`auto_create`, **to verify**); the same webhook check also removes anyone joining an ended room.
4. **Short token lifetime (15 min)** limits how long old tokens stay useful.
5. **Not solved, accepted for v1:** a removed guest rejoining with a fresh guest identity and the same code. A "rotate code" or "lock room" action (R-08) was **declined for v1 by the product owner on 2026-12-02**, so removal of a determined guest is best-effort. The owner's real remedy is ending the room and creating a new one. Revisit if abuse appears.

## 7. Privacy (PRIV-01 to PRIV-05, D-02, D-04)

- No recording and no server-side transcription; nothing from call content is stored.
- Minimum personal data: email and display name for accounts; display name only for guests.
- **Capture exclusion is on by default (D-04):** it only excludes the app's own window from other apps' capture. The setting is visible and changeable in the UI; users are told that their own screenshots also skip the window.
- **No indicator is required while the window is hidden (D-02).** This departs from the original wording of requirement §4.6 and §9. Compensating facts: hiding is an explicit user action, the toggle key restores the window, Windows shows its own mic and camera in-use indicators, every capture still needs an explicit user action, and there is no hidden background capture.
- Screen capture: the user picks the source in the app's picker every time. No capture without a fresh selection.
- Telemetry: none by default; Sentry (if ever added) is opt-in and contains no call content (Q-14).

## 8. Secrets and configuration

| Secret | Held by | Never in |
|---|---|---|
| LiveKit API key and secret | API environment, LiveKit server config | Repo, installer, desktop app, logs |
| JWT signing key | API environment | Repo, installer |
| Database URL | API environment (and migration runs on your approval) | Repo, installer |
| Code-signing material (later) | CI secret store or local machine | Repo |

The desktop app contains only public values (API URL, LiveKit URL). Claude Code is configured to deny reading `.env*` and `secrets/`.

## 9. Security checklist (checked off only with evidence; see `docs/security/BASELINE_VERIFICATION.md`)

Status 2026-12-02 (Phase H). `[x]` = evidenced by a test or scan that was run; `[ ]` = open.

**Electron**
- [x] `contextIsolation`, `sandbox`, no `nodeIntegration` asserted in a test (E2E reads the effective web preferences)
- [x] No raw `ipcRenderer` exposed; one preload method per channel (E2E checks bridge keys; scan)
- [x] Every IPC handler validates sender origin and Zod input (one channel exists today; unit tests for the sender rules)
- [x] CSP set and tested; navigation and new windows blocked (E2E: header, `location` change, `window.open`)
- [x] Permission handlers deny all but `media` and `display-capture` for the app origin (unit tests, E2E geolocation denied)
- [ ] Screen capture granted only from a fresh one-time selection (not built; E2E confirms capture is **not** granted without it)
- [ ] Refresh token stored with async `safeStorage` (not built)
- [x] App link parser tested with hostile inputs; never auto-acts (built 2026-12-04: `packages/shared/src/app-link.ts`, 26 unit cases, real-app E2E; independent review still to do)
- [x] Electron fuses set and read back from the built exe; hardened exe launches; packaged smoke test passes

**API**
- [ ] Argon2 hashing, refresh rotation with reuse detection
- [x] Zod validation on every route; generic errors (one route exists today; M1 review 2026-12-02)
- [ ] Rate limits on login, register, join, token
- [ ] Owner-only checks on remove and end, enforced server-side
- [ ] Audit events written; no call content or secrets in logs

**Realtime**
- [x] Tokens room-scoped, 15 min, minimal grants, `canPublishData` off (API tests; real LiveKit accepted a real token and rejected a tampered one)
- [ ] Room size limit enforced before issuing a token
- [ ] Webhook enforcement for blocked identities and ended rooms
- [ ] Self-hosted server: TLS valid, only needed ports open, keys not exposed

**Supply chain and process**
- [x] Exact pins and lockfile committed; `pnpm audit` at CI level (high) clean (2 moderate build-tooling findings remain, recorded)
- [x] Install scripts restricted (`allowBuilds` in `pnpm-workspace.yaml`; an unlisted script stopped the install, `ERR_PNPM_IGNORED_BUILDS`)
- [x] No secrets in the repository (static scan of tracked and unignored files; `.env` ignored; not a substitute for a scan tool on a full history)
- [ ] Installer and update signing decision made (Q-11)

## 10. Residual risks and open items

1. Guest removal is best-effort; R-08 (rotate or lock) declined for v1, risk accepted (section 6).
2. D-02 reduces on-screen transparency while hidden (accepted by the product owner).
3. Unsigned installers show a SmartScreen warning and give weaker update trust (Q-11).
4. Self-hosting shifts patching and TLS renewal to you.
5. Everything above is design only; an independent review (`security-auditor` agent, then a human pass) comes with the implementation, not before.
