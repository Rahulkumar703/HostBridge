# HostBridge: Project handover

_Written 2026-12-02, end of the setup phases (A to I). This is the one document to read when you come back to the project. For day-to-day progress see [`PROJECT_STATUS.md`](PROJECT_STATUS.md)._

## 1. Where the project stands

**Update 2026-12-02 (end of Milestone M1 work): the first real call works locally.** Two copies of the app join a room through the local LiveKit server, with a token API, a join screen and a call screen in the new black-and-white design. This is proven by automated tests with synthetic camera and microphone (video frames, audio, UDP, Opus FEC/RED, cleanup on leave); **the manual call with your real camera and microphone also passed (you reported all checks passed on 2026-12-02); anything across networks is still untested.** Still not built: accounts, rooms with owners, screen sharing, shortcuts, hide/show, app links. Details: [`planning/M1_PLAN.md`](planning/M1_PLAN.md) (section 0 has progress), [`performance/2026-12-02-m1-first-measurements.md`](performance/2026-12-02-m1-first-measurements.md).

Before M1 the project was foundation only: a secure Electron app skeleton, a health-only API, a shared package, local Postgres and LiveKit in Docker, tests, tooling, and the AI engineering team in `.claude/`.

Git: local commits on `main` (nothing pushed; there is no remote yet). M1 work is uncommitted until you say so.

**Design (D-14):** minimal, rounded, black and white, CRED-like. Guide: [`development/DESIGN_SYSTEM.md`](development/DESIGN_SYSTEM.md); use `/ui-review` after UI changes.

## 2. Repository structure

```
HostBridge/
├─ apps/
│  ├─ desktop/      Electron app (main, preload, renderer, e2e tests)       27 files
│  └─ api/          Hono API (health route only)                            5 files
├─ packages/
│  └─ shared/       Zod schemas, IPC contracts, constants, room code rules  9 files
├─ infrastructure/  Docker Compose: Postgres 18.6 + LiveKit v1.13.11        3 files
├─ docs/
│  ├─ product/      requirements, feature matrix, open questions + decisions, acceptance criteria
│  ├─ architecture/ system, Electron, realtime, security, data, technology selection, upgrade policy, 11 ADRs
│  ├─ planning/     Phase E approval package
│  ├─ development/  SETUP, MODEL_POLICY, DOCUMENTATION_RESEARCH
│  ├─ security/     BASELINE_VERIFICATION
│  └─ HANDOVER.md, PROJECT_STATUS.md
├─ .claude/         agents (6), rules (11), skills (10), hooks (4), settings.json
├─ .github/workflows/ci.yml   (written, never run: no GitHub remote yet)
└─ requirement.md (original, never edited), CLAUDE.md, README.md, package.json, pnpm-workspace.yaml, pnpm-lock.yaml
```

About 118 tracked files. Secrets live only in `infrastructure/.env` (git-ignored, generated for you; never read by Claude).

## 3. Installed versions (checked on this PC, 2026-12-02)

| Area | Version |
|---|---|
| Node.js / pnpm / Git | 24.23.0 / 12.23.0 / 2.55.0 |
| Docker / Compose | 29.9.3 / v5.7.1 (Docker Desktop must be running) |
| Electron / electron-vite / electron-builder | 45.5.0 / 6.0.0 / 26.18.1 |
| React / TypeScript / Vite / Tailwind | 19.3.1 / 6.0.3 / 8.3.8 / 4.3.5 |
| Vitest / Playwright / ESLint / Prettier | 5.1.1 / 1.65.1 / 10.15.0 / 3.10.1 |
| Hono / Zod / tsx | 4.13.20 / 4.6.7 / 4.23.15 |
| Docker images | `postgres:18.6-trixie`, `livekit/livekit-server:v1.13.11` |

**Approved but not installed yet** (installed when a feature needs them, exact pins in [`planning/PHASE_E_APPROVAL_PACKAGE.md`](planning/PHASE_E_APPROVAL_PACKAGE.md)): `livekit-client` 2.25.0, `livekit-server-sdk` 2.20.1, `drizzle-orm` 0.45.4 + `drizzle-kit` 0.31.11, `pg` 8.23.1 + `@types/pg`, `jose` 6.2.18, `@node-rs/argon2` 2.2.2, `pino` 10.4.0, `@tanstack/react-query` 5.108.2. Deliberately not chosen: Electron Forge, mediasoup, `electron-updater` (waits for Q-10/Q-11), Sentry (Q-14).

## 4. Why these technologies

Full table with reasons, alternatives and risks: [`architecture/TECHNOLOGY_SELECTION.md`](architecture/TECHNOLOGY_SELECTION.md). The short version:

- **Electron + React + TypeScript:** required by the product; maintained, and the security model (isolation, sandbox, validated IPC) is well understood.
- **TypeScript 6, not 7:** `typescript-eslint` does not support TypeScript 7 yet.
- **electron-builder, not Forge:** you need an NSIS installer and `electron-updater`.
- **LiveKit, self-hosted, not mediasoup:** it already includes signaling, quality layers and a relay; mediasoup is a library we would have to build a server around.
- **Hono on Vercel first, Postgres on Neon, `pg` driver:** per your requirement; `pg` instead of Neon's driver so the same code works against the local Docker database.
- **pnpm:** your choice (D-05). **Docker locally:** your choice (D-12).
- Dependency rules: exact versions, 7-day-old minimum, whole-tree `pnpm audit`, approval before every install ([`architecture/DEPENDENCY_UPGRADE_POLICY.md`](architecture/DEPENDENCY_UPGRADE_POLICY.md)).

## 5. Decisions you made

| ID | Decision |
|---|---|
| D-02 | No activity indicator is required while the window is hidden (departs from the original wording of requirement §4.6 and §9) |
| D-03 | One remappable key hides and restores the window; "hide from capture" is a separate setting |
| D-04 | Hide from capture is on by default |
| D-05 | pnpm |
| D-06 | No tray, no taskbar entry |
| D-07 | LiveKit self-hosted on a VM you control (LiveKit confirmed as ADR-0003) |
| D-08 | Guests may join without an account |
| D-09 | Room owner can remove participants and end the room (rotate or lock room declined for v1: removing a determined guest is best-effort) |
| D-10 | Join links are app links (`hostbridge://join/<code>`), pre-fill only, never auto-join |
| D-11 | Limits confirmed: 8 per room (limit 10), 3 simultaneous sharers |
| D-12 | Local database and services run in Docker |
| Also | API on Vercel first (ADR-0010); room code 10 characters, expiry 24 h / owner end / 2 h after empty (ADR-0009) |

Details and consequences: [`product/OPEN_QUESTIONS.md`](product/OPEN_QUESTIONS.md) ("Resolved decisions") and the ADRs in [`architecture/decisions/`](architecture/decisions/).

## 6. The AI engineering team (`.claude/`)

The main Claude Code session is the **orchestrator**. It calls specialists; you rarely need to call them yourself.

| Agent | Model | Can edit | Use for |
|---|---|---|---|
| `architect` | Opus 5.5 | nothing (read-only) | Design decisions, trade-offs, ADR text |
| `security-auditor` | Opus 5.5 | nothing (read-only) | Threat modeling, security reviews |
| `electron-engineer` | Sonnet 5.5 | main, preload, IPC contracts | Windows and Electron work |
| `frontend-engineer` | Sonnet 5.5 | renderer | React UI, accessibility |
| `realtime-engineer` | Sonnet 5.5 | realtime and media code | LiveKit, tracks, reconnect |
| `qa-performance-engineer` | Sonnet 5.5 | tests and docs only | Tests, measurements |

Models above were reported by the agents themselves when called on 2026-12-02. "Can edit" is an instruction in each prompt, not a technical barrier. **There is no automatic model routing**; see [`development/MODEL_POLICY.md`](development/MODEL_POLICY.md).

**Skills** (you type `/name`; the audit ones cannot be started by Claude itself):

| Skill | Purpose |
|---|---|
| `/plan-feature` | Plan before coding; you approve |
| `/implement-feature` | Build an approved plan in small steps with tiered checks |
| `/architecture-review` | Review a design against the docs (Opus) |
| `/security-audit` | Independent security review (Opus, read-only) |
| `/test-feature` | Write and run tests (Sonnet QA) |
| `/performance-audit` | Measure against the resource budgets |
| `/dependency-audit` | Vulnerabilities and updates, no installs |
| `/release-check` | Full pre-release verification, GO or NO-GO |
| `/documentation-research` | Verify versions and APIs in official docs |
| `/ui-review` | Review screens against the design system, from real screenshots |

**Rules** load only when matching files are touched (Electron security, TypeScript, React, backend, realtime, testing, performance; documentation and Git always). **Hooks** run by themselves: dangerous commands are blocked; edited files are formatted; a type check runs at the end of a turn only if TypeScript changed; compaction is told what to keep. **Permissions:** `pnpm` check/build scripts and read-only Docker are allowed; installs, `docker pull/down/run/exec`, `git push`, migrations and deploys ask first; `.env` and secrets are denied.

## 7. Token efficiency (practical habits)

Ask for one feature at a time; start with `/plan-feature`. Use `/clear` between unrelated tasks and `/compact` at the end of a phase; `docs/PROJECT_STATUS.md` is the short source of truth afterwards. Let agents return short reports. Details: [`development/MODEL_POLICY.md`](development/MODEL_POLICY.md) section 3.

## 8. Documentation lookups (Context7)

Context7 is connected through `.mcp.json` (hosted endpoint, no key) and its two tools are pre-approved. It was used throughout and answered live again in Phase H. Order of sources and rules: [`development/DOCUMENTATION_RESEARCH.md`](development/DOCUMENTATION_RESEARCH.md). If Claude Code asks you to approve the project's MCP server, approving is expected.

## 9. Security configuration

Skeleton baseline (details and evidence: [`security/BASELINE_VERIFICATION.md`](security/BASELINE_VERIFICATION.md)): context isolation, sandbox, no Node in the renderer, strict CSP, deny-by-default permissions, locked navigation, no new windows, validated IPC with sender checks, custom `app://` origin with path-traversal protection, Electron fuses set in the packaged exe, secrets out of the repo, loopback-only Docker ports, restricted install scripts.

**Not covered yet:** everything on the API, accounts, tokens, rate limits, LiveKit and database side (not built); the one-time screen-capture picker; `safeStorage` token storage; the app link parser; behavior on a clean Windows 10/11 machine; code signing; a secrets scan of full history; any penetration test. The security checklist with open items: [`architecture/SECURITY_ARCHITECTURE.md`](architecture/SECURITY_ARCHITECTURE.md) section 9.

## 10. Verified results (run 2026-12-02 on this PC, not in CI)

| Check | Result |
|---|---|
| `pnpm install --frozen-lockfile` | OK; also OK in a clean copy of the repo |
| `pnpm typecheck` | 3 packages, 0 errors |
| `pnpm lint`, `pnpm format:check` | clean |
| `pnpm test` | 192 passed (shared 39, API 37, desktop 116), after M1 and its review fixes |
| `pnpm test:e2e` | 6 passed against the dev build; the same 6 passed against a packaged test build (before M1) |
| `pnpm test:e2e:call` | 2 passed: two real app instances in a call on real LiveKit (synthetic media) |
| `pnpm build`, `pack:win` | OK; fuses read back from the built exe; the hardened exe launches |
| `pnpm audit` | 0 critical, 0 high; 2 moderate (`minimatch`, build tooling) |
| Hook and config script | 48 checks passed |
| Security scan script | 26 checks passed |
| Docker services | Postgres 18.6 and LiveKit 1.13.11 started and answered (checked once) |
| Independent security review | Opus: "pass with fixes"; fixable findings fixed |

Not measured yet: CPU and memory against the budgets, any real call, Windows 10, the NSIS installer.

## 11. What you still have to do (by hand)

| When | Task |
|---|---|
| Now | Create a private GitHub repository and add it as `origin` (tell Claude; it never pushes unasked). The first CI run will test `ci.yml`, which has never run |
| Each session | Start Docker Desktop before `pnpm services:up`. Stop the services when measuring performance |
| Soon | Type `/security-audit` and `/plan-feature` once to see the skills work |
| Soon | Check Docker Desktop's licence terms for your use |
| Before M1 ends | Answer Q-13 (free-tier limits and budget), Q-16 (TURN and firewalls), Q-20 (exclusive mic) |
| Internet test (M1/M2) | Pick a VM provider (Oracle Always Free is a candidate, unverified), buy a domain, set DNS, set up TLS certificates |
| M2 | Create Neon and Vercel accounts (you enter credentials; Claude never does) |
| Before first beta | Real app icon and name/appId (placeholder `com.hostbridge.app`), `author` in package.json |
| Before wider release | Code-signing decision (Q-11); manual install tests on a clean Windows 10 and 11 |

## 12. Open questions by milestone

M1: Q-13, Q-16, Q-20. M2: Q-08 (screen share details), Q-09 (email verification), Q-15 (audit retention). M3: Q-12 (shortcut keys and move/resize), Q-18 (proof for capture exclusion). M4: Q-14 (monitoring), Q-17 (budgets for 3 shares). M5: Q-10 (auto-update timing), Q-11 (signing). Housekeeping: Q-19/R-01 (HostBridge name, already used), Q-21. All in [`product/OPEN_QUESTIONS.md`](product/OPEN_QUESTIONS.md).

## 13. How to work day to day

1. **Start a feature:** `/plan-feature M1` (or a requirement ID). Read the plan; approve or change it.
2. **Build it:** `/implement-feature <plan>`. Claude splits the work, uses at most two or three agents at a time, runs the cheap checks as it goes, and stops to ask before any new dependency, migration, security change, push or deploy.
3. **Check it:** `/test-feature`, then `/security-audit` for anything touching Electron, tokens or the API.
4. **Measure it:** `/performance-audit` after realtime work and before releases.
5. **Before a release:** `/release-check <version>`, then `/dependency-audit`.
6. **Keep notes honest:** every phase updates `docs/PROJECT_STATUS.md`; decisions go into `OPEN_QUESTIONS.md` and ADRs. Claude never claims a test passed without running it.

## 14. Recommended next phase: Milestone M1 (first real call)

Goal (requirement §11): API token endpoint and a 2-person audio and video call, locally first.

1. **Plan** with `/plan-feature M1`; answer Q-13, Q-16, Q-20.
2. **Prepare:** start Docker Desktop, `pnpm services:up`; approve installing `livekit-client` (desktop) and `livekit-server-sdk` (API).
3. **API:** config module (validated environment), `POST /rooms/:code/token` for a guest with a display name, room-scoped 15-minute token, minimal grants, rate limit placeholder, shared Zod schemas (`realtime-engineer` with the main session).
4. **Desktop:** connect, publish mic and camera with the documented room options, show remote tiles, leave and clean up every track; extend the CSP `connect-src` with the exact local origins; confirm `getUserMedia` works on the `app://` origin (`electron-engineer`, `frontend-engineer`).
5. **Tests:** unit tests with fakes; an E2E with two app instances (separate user-data folders) and Chromium's fake-media switches; a first 1:1 resource measurement.
6. **Resolve the "verify in M1" items:** Opus in-band FEC and RED, LiveKit's `auto_create` setting, client and server version match, UDP through Docker Desktop.
7. **Review:** `/security-audit`, then update the architecture docs and ADRs for anything the prototype changed. The prototype can still disprove LiveKit (ADR-0003); stop and decide if it does.

Not in M1: accounts, rooms, owner controls, screen share, shortcuts, app links, real internet testing.

## 15. Known limitations and unverified points

- Hooks: the formatter was seen firing live; the end-of-turn type check and the PreCompact hook are tested as scripts but their live firing is not yet observed. Agent edit limits are instructions only.
- Skills other than `documentation-research` have not been run.
- CI has never run. No icon, no code signing, no installer built (only the unpacked app).
- `hostbridge://` registration (runtime `setAsDefaultProtocolClient`, uninstall cleanup) is untested with a real install; electron-builder's `protocols` option is macOS only.
- Mermaid diagrams in the docs were not rendered or syntax-checked.
- Playwright's Electron support is experimental; one test uses an undocumented Electron method (noted in the test).
- Free-tier and licence facts (Neon, Vercel, Oracle, Docker Desktop) change; re-check before launch.
- Windows 10 was not tested; this PC runs Windows 11.

## 16. Quick reference

```powershell
pnpm install            # install (exact versions, frozen lockfile in CI)
pnpm dev:desktop        # run the app
pnpm dev:api            # run the API on http://127.0.0.1:8787
pnpm services:up        # start local Postgres and LiveKit (Docker Desktop must run)
pnpm services:stop      # stop them (data is kept)
pnpm typecheck; pnpm lint; pnpm format:check; pnpm test; pnpm test:e2e; pnpm build
pnpm test:e2e:call      # two-app call test (needs pnpm services:up; starts the API itself)
pnpm audit:deps         # fails on high/critical
```

More: [`development/SETUP.md`](development/SETUP.md), [`../README.md`](../README.md), [`../CLAUDE.md`](../CLAUDE.md).


## Update 2026-12-05

This file was last fully written on 2026-12-02. Current progress is in `PROJECT_STATUS.md` and `planning/PROGRESS_2026-12-04.md`. Since then: M2 (accounts, rooms, screen share) and M3 (window keys, opacity, click-through, app links, own title bar) are built; version 0.3.2. Newer commands: `pnpm services:up|stop|down|status|logs` (and `:preprod`), `pnpm test:e2e` (skeleton), `pnpm test:e2e:call` (two or more app instances on real LiveKit, needs Docker). Environments: `HOSTBRIDGE_ENV` dev, preprod, prod (see `apps/api/.env.example`). Desktop logs to a rotating redacted file. Next: M4.
