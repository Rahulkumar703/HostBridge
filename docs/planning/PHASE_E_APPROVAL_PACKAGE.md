# HostBridge: Phase E Approval Package

_Written 2026-12-02. **Nothing in this document has been done.** It lists what Phases F to I would create, install and configure, so you can approve, change or reject each part. No dependency is installed, no account is created, nothing is committed or published until you approve._

Sources: `docs/architecture/TECHNOLOGY_SELECTION.md` (exact versions, checked 2026-12-02), `docs/architecture/*.md`, `docs/product/OPEN_QUESTIONS.md`.

## 1. What you are approving

| # | Item | Needs approval because |
|---|---|---|
| A | Folder structure (section 2) | Shapes the whole project |
| B | Dependencies and exact versions (section 3) | New packages, supply-chain risk |
| C | Install commands, including Node and pnpm (section 4) | Changes your PC |
| D | External services and costs (section 5) | Accounts, money, maintenance |
| E | Claude Code configuration (section 6) | Hooks and permissions run on your PC |
| F | Bootstrap scope (section 7) | What gets built now vs later |
| G | Decisions still open (section 8) | Needed before or during bootstrap |

## 2. Proposed folder structure

```
HostBridge/
├─ apps/
│  ├─ desktop/            Electron app (electron-vite): src/main, src/preload, src/renderer
│  └─ api/                Hono API: src/routes, src/db (Drizzle)
├─ packages/
│  └─ shared/             Zod schemas, types, IPC contracts, constants
├─ docs/                  product, architecture (+ decisions), planning, development (later: security, testing, performance, releases)
├─ .github/workflows/     CI (typecheck, lint, tests, build, audit)
├─ .claude/               agents, rules, skills, hooks, settings.json
├─ CLAUDE.md  README.md  requirement.md (unchanged)  .gitignore  .mcp.json
├─ package.json  pnpm-workspace.yaml  pnpm-lock.yaml  tsconfig.base.json  eslint.config.js  .prettierrc
└─ infrastructure/        Docker Compose for local services (D-12): docker-compose.yml, livekit/livekit.dev.yaml, .env.example
```

`infrastructure/` is now justified by your Docker decision (D-12, ADR-0011). Its `.env` file (real passwords and keys) is git-ignored; only `.env.example` with placeholders is committed. Production LiveKit config for the VM is added there later.

Left out on purpose: `services/signaling` (LiveKit provides signaling), a root `tests/` folder (tests live beside the code they test, E2E in `apps/desktop/e2e`), any extra package or service. Package names use a private scope: `@hostbridge/desktop`, `@hostbridge/api`, `@hostbridge/shared`.

## 3. Dependencies (exact versions, all clean in the OSV check on 2026-12-02)

**Root (tooling, dev only)**

| Package | Version |
|---|---|
| typescript | 6.0.3 |
| eslint | 10.15.0 |
| typescript-eslint | 8.74.0 |
| prettier | 3.10.1 |
| vitest | 5.1.1 |
| @playwright/test | 1.65.1 (Electron support is experimental) |

**`@hostbridge/desktop`**

| Package | Version | Kind |
|---|---|---|
| react, react-dom | 19.3.1 | runtime |
| livekit-client | 2.25.0 | runtime |
| @tanstack/react-query | 5.108.2 | runtime |
| electron | 45.5.0 | dev |
| electron-vite | 6.0.0 | dev |
| vite | 8.3.8 | dev |
| @vitejs/plugin-react | 6.3.0 | dev |
| tailwindcss, @tailwindcss/vite | 4.3.5 | dev (optional, justified in the selection doc) |
| electron-builder | 26.18.1 | dev |
| @testing-library/react | 16.3.3 | dev |

**`@hostbridge/api`**

| Package | Version | Kind |
|---|---|---|
| hono | 4.13.20 | runtime |
| drizzle-orm | 0.45.4 | runtime |
| pg | 8.23.1 | runtime (replaces `@neondatabase/serverless`, see below) |
| @types/pg | 8.23.1 | dev |
| zod | 4.6.7 | runtime |
| jose | 6.2.18 | runtime |
| @node-rs/argon2 | 2.2.2 | runtime |
| livekit-server-sdk | 2.20.1 | runtime |
| pino | 10.4.0 | runtime |
| @hono/node-server | 2.1.11 | dev (local run) |
| drizzle-kit | 0.31.11 | dev |

**`@hostbridge/shared`:** zod 4.6.7.

**Change caused by Docker (D-12):** Neon's serverless driver only works through Neon's own proxy, not against a plain Postgres container. To use the same code locally and in production, the API uses **`pg` (node-postgres)** with a small pool and Neon's pooled connection string. Connection counts on Vercel functions are to be verified in M2.

**Container images for local services (not npm packages):**

| Image | Tag | Purpose |
|---|---|---|
| postgres | `18.6-trixie` (Neon's default major is 18) | Local database |
| livekit/livekit-server | `v1.13.11` | Local media server and signaling |

**Not installed now:** electron-updater (waits for Q-10 and Q-11), @sentry/electron (waits for Q-14), mediasoup, Electron Forge, @livekit/components-react, Zustand.

**Versions I have not chosen yet** (small supporting packages; I will research and show them before installing): `@types/node`, `@types/react`, `@types/react-dom`, a DOM test environment (jsdom or happy-dom), `@testing-library/dom`.

## 4. Install and setup commands (not run yet)

Each would be shown to you again, one step at a time, when we reach Phase F.

1. **Node.js:** your PC has v24.18.0; the pinned line is **24.23.0** (same major, newer patch). Install from nodejs.org, or with `winget` if that exact version is available (I would check first). This is a download and an installer, so you approve it.
2. **pnpm 12.23.0:**
   ```powershell
   npm install -g pnpm@12.23.0
   ```
   (global install; the alternative is Corepack, whose Windows behavior with Node 24 I have not verified).
3. **Workspace and packages**, with exact pins (`-E`), for example:
   ```powershell
   pnpm add -w -D -E typescript@6.0.3 eslint@10.15.0 typescript-eslint@8.74.0 prettier@3.10.1 vitest@5.1.1 @playwright/test@1.65.1
   pnpm --filter @hostbridge/desktop add -E react@19.3.1 react-dom@19.3.1 livekit-client@2.25.0 @tanstack/react-query@5.108.2
   ```
   and the rest of the table in section 3.
4. **Dependency install scripts:** recent pnpm blocks install scripts of dependencies unless you allow them (I have not verified the pnpm 12 setting). Electron needs one to download its binary; I would allow only the packages that need it and list them for your approval.
5. **First build with electron-builder** downloads installer tools (NSIS and related) from the internet on first run; I would tell you before running it.
6. **Docker (D-12):** the Docker CLI (29.9.3) and Compose (v5.7.1) are installed, but **the Docker daemon was not running** when I checked, so **you need to start Docker Desktop** (WSL2 is present). Then, when we reach the local-services step:
   ```powershell
   docker compose -f infrastructure/docker-compose.yml pull
   docker compose -f infrastructure/docker-compose.yml up -d
   ```
   `pull` downloads the two images (size not measured). You create `infrastructure/.env` from `.env.example` with your own generated passwords and keys; I never read or print them.

## 5. External services and possible costs

Prices below are **not researched** unless stated; they are the items you would need to look up and decide. I cannot create accounts or enter payment details; those steps are yours.

| Service | Purpose | Cost (known or unknown) | When needed | Your action |
|---|---|---|---|---|
| GitHub account and repository | Source, CI, releases | Free tier (not researched in detail) | CI and releases (M5) | Create repo; tell me the remote when ready. I never push without asking |
| Neon (Postgres) | Database | Free plan per Neon's 2026 docs: 100 CU-hours, 1 GB, scales to zero | First API database work (M1/M2) | Create account and project; give me nothing secret, you put the URL in Vercel or `.env` |
| Vercel | API hosting (if ADR-0010 option A) | Hobby is free but **non-commercial only** | First deploy (M2) | Account; I never deploy without asking |
| VM for LiveKit | Media server | Oracle Always Free is a candidate ($0, rules and capacity **not verified**); a small paid VM otherwise (price not researched) | M1 (real internet test) | Choose provider, create VM |
| Domain name | `wss://` signaling, TURN, API | Not researched (usually a yearly fee) | M1 | Buy and point DNS records |
| TLS certificates | Trusted certificates for the domain and TURN | Not researched (commonly free automated issuers exist; verify) | M1 | Set up on the VM |
| Docker Desktop (already installed) | Runs local Postgres and LiveKit (D-12) | Free for personal use; **licence terms for your situation not checked**. Uses RAM (this PC has 15.9 GB) | Phase F onward | Start Docker Desktop; stop it when measuring performance |
| Local Postgres and LiveKit containers | Development | Free images; a download of a few hundred MB (not measured) | M1 (or Phase F if you want the stack up early) | I ask before pulling |
| Code signing certificate | Installer trust, SmartScreen | Paid, price not researched; Q-11 open | Before wider release | Decide later |
| Sentry | Crash reports | Deferred (Q-14) | Later | n/a |

**Nothing external is needed for Phase F (bootstrap).** It runs entirely on your PC; with Docker (D-12) even the database and media server run on your PC, so Neon, Vercel, the VM and the domain are only needed when you want to test over the internet (M1/M2).

## 6. Claude Code configuration (Phase G)

Already in place: `settings.json` permissions and safety hook, 6 agents, 3 rules, 3 skills, `CLAUDE.md`, Context7 in `.mcp.json`.

To add:

| Item | Detail |
|---|---|
| **Rules** (path-scoped) | `electron-security` (desktop main and preload), `typescript` (all `.ts`), `react` (renderer), `backend` (API), `realtime` (media code), `testing` (test files), `performance` |
| **Skills** | `implement-feature`, `security-audit`, `test-feature`, `performance-audit`, `release-check`, `dependency-audit` |
| **Hooks** | After an edit: format that file with Prettier. Before commit-like actions: nothing automatic. When Claude finishes a turn: a quick type check only if code changed. Before compaction: remind to update `docs/PROJECT_STATUS.md`. Tiered checks: file edit = format and targeted checks; module done = unit tests; feature done = integration and E2E; release = full suite |
| **Permissions** | Allow `pnpm` scripts for lint, typecheck, test, build. Docker: allow `docker compose ps`, `logs`, `up -d`, `stop` for the project's compose file; ask before `pull`, `down`, anything with `-v` (it deletes the database volume), `docker run`, `rm`, `system prune`. Keep asking for install, update, remove, publish, migrations (including against the local container), deploys, `git push`, amend, rebase, reset. Keep denying `.env*` (including `infrastructure/.env`), force push, recursive delete. No permission bypass |
| **Model policy** | `docs/development/MODEL_POLICY.md`: Opus for architecture and critical security reviews; Sonnet for orchestration and implementation; Haiku for simple exploration and routine docs. Models are set in each agent file. Routing is **not automatic**; the main session or you choose |
| **Context7** | Already connected and working in this session; `.mcp.json` shares it with the repo |
| **CI** | One GitHub Actions workflow: on `windows-latest` install with a frozen lockfile, typecheck, lint, unit tests, build, `pnpm audit`. Integration tests that need Postgres and LiveKit containers run in a separate job on a Linux runner (Windows runners do not run Linux containers). No deployment job until release requirements exist. Written as a file; nothing runs until a GitHub remote exists |

## 7. Bootstrap scope (Phases F to H), and what is not built

**Built:** `infrastructure/docker-compose.yml` with local Postgres 18 and LiveKit (ports bound to localhost, secrets from a git-ignored `.env`), plus `pnpm` scripts to start and stop them; the monorepo and tooling; an Electron skeleton with the secure defaults (isolation, sandbox, CSP, permission handlers, one validated example IPC channel, single instance, no tray, `skipTaskbar`, hidden-then-shown window with capture exclusion applied); a React shell page; a `shared` package with one Zod schema; an API skeleton with a health route only; lint, format, type check and test setup with one or two real tests; CI file; README and development setup docs.

**Verified with real runs and reported honestly:** dev startup, production build, unit tests, lint, type check.

**Not built:** calls, rooms, accounts, screen share, shortcuts, app links, database schema, deployment. Those are M1 and later and each gets its own plan.

## 8. Decisions I still need from you

| # | Decision | My recommendation | Needed by |
|---|---|---|---|
| 1 | Approve structure, dependencies and commands (sections 2 to 4), including the switch from the Neon driver to `pg` for Docker parity | Approve | Start of Phase F |
| 2 | Confirm LiveKit as the media server (ADR-0003) | Yes | Phase F (shapes the skeleton) |
| 3 | Where the API runs (ADR-0010) | Vercel first, built portable | M2 |
| 4 | "Rotate code" or "lock room" for owners (R-08) | Yes, small action | M2 |
| 5 | Room code length and expiry (10 characters; 24 h, 2 h after empty) | Yes | M2 |
| 6 | Commit the current docs and config as a baseline before Phase F | Yes | Before Phase F |
| 7 | Remaining product questions Q-08 to Q-18, Q-20 | Answer at each milestone | See `OPEN_QUESTIONS.md` |

I will ask these one at a time.
