# Development setup (Windows)

_Written 2026-12-02, updated 2026-12-26. The commands were run on Windows 11 with the versions listed; the 2026-12-26 changes were checked against the code, not by a new setup from zero._

For using the app, see the [user guide](../USER_GUIDE.md).

## 1. Prerequisites

| Tool | Version | Check |
|---|---|---|
| Node.js | 24.23.0 or newer 24.x (the repo requires `>=24.23.0 <25`) | `node --version` |
| pnpm | 12.23.0 | `pnpm --version` |
| Git | any recent | `git --version` |
| Docker Desktop | for the local services (Postgres, LiveKit, API) | `docker info` must show a server version |

Install pnpm (npm 12 blocks install scripts by default, and pnpm needs its own):

```powershell
npm install -g --allow-scripts=pnpm pnpm@12.23.0
```

## 2. Install and run

```powershell
pnpm install
```

For a first setup, follow the numbered steps in the [README](../../README.md#setup-guide-for-developers-windows-10-2004-or-windows-11): they are complete and in order. This page has the details behind them.

`pnpm install` only runs dependency install scripts allowed in [`pnpm-workspace.yaml`](../../pnpm-workspace.yaml) (`allowBuilds`); anything unlisted stops the install until you decide. Electron 45 has no install script: it downloads its binary (about 360 MB unpacked, then cached) the first time it is needed, for example on the first `pnpm dev:desktop` or `pnpm test:e2e`. That first run needs internet access and takes longer.

## 3. Local services (Docker)

1. Start Docker Desktop and wait until it is running.
2. Create the settings files, once. This writes `infrastructure/.env` and `apps/api/.env.local` with random secrets. Both are git-ignored; never commit them.

```powershell
pnpm setup:env
```

3. Start and check:

```powershell
pnpm services:up
```

```powershell
pnpm services:status
```

4. Create the database tables. Do this on the first setup, and again whenever an update brings new files in `apps/api/drizzle/`. Starting the services never changes the database. Without this step, accounts and rooms do not work.

```powershell
pnpm --filter @hostbridge/api db:migrate
```

| Service | Address | Note |
|---|---|---|
| Postgres 18 | `127.0.0.1:5432`, database and user `hostbridge` | Password from `.env`; data in the Docker volume `hostbridge_pgdata` |
| API | `http://127.0.0.1:8787` | Built from `apps/api`; secrets from `apps/api/.env.local`. To run it from the source instead, see section 6 |
| LiveKit server | `http://127.0.0.1:7880` (signaling), `7881/tcp`, `7882/udp` (media) | Keys from `.env`; TURN off locally |

Stop with `pnpm services:stop` (data is kept). Deleting the data volume (`docker compose ... down -v`) wipes the database; do it only on purpose.

### Changing the preprod host address

One command writes the address into all three preprod env files (`apps/desktop/.env.preprod`, `apps/api/.env.preprod`, `infrastructure/.env.preprod`) and keeps their other lines: `pnpm host:set <ip>`. Without an address it uses `tailscale ip -4`; `--dry-run` shows what would change. Then run `pnpm services:up:preprod`. A desktop rebuild (`pack:win:preprod`) is only needed to change the default address baked into the app; anyone can instead add the host's address as a server tile in the app under Settings > Server. Test: `pnpm test:scripts`. Status: recommendation, implemented in `scripts/set-host.mjs`.

### Preprod (Tailscale test setup) secrets

When an update has new files in `apps/api/drizzle/`, run `pnpm --filter @hostbridge/api db:migrate` first: starting the services never changes the database.

`pnpm services:up:preprod` needs `infrastructure/.env.preprod` (created by `pnpm host:set`) and its own secrets file `apps/api/.env.preprod.docker` (git-ignored; example: `apps/api/.env.preprod.docker.example`). If that file is missing, the script creates it with random `JWT_SECRET`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` and `ALLOWED_ORIGINS=app://hostbridge`. It refuses to start if a secret is short or equals the dev value (`apps/api/.env.local`, `infrastructure/.env`). The preprod API container loads only this file, and the LiveKit container gets the same key and secret from it, so preprod never shares dev secrets. The database password still comes from `infrastructure/.env` (shared Postgres). Outside dev (preprod and prod) the API requires `ALLOWED_ORIGINS`; it has no default there. Preprod apps must be built with the preprod key (`pack:win:preprod`); a dev-built app cannot get tokens from preprod. Decision record: recommendation, implemented in code; not yet run against a real preprod stack unless noted in `docs/PROJECT_STATUS.md`.

Server choice (ADR-0023, replaces the per-target choice of ADR-0020): the build's own address pair is the built-in server tile (not editable). Settings > Server also lets you add servers by address (up to 10, kept in `environment-selection.json` in the data folder; an older own address migrates into this list). One selected server gives both the API (:8787) and LiveKit (:7880) address and applies after a restart. There is no localhost or prod tile; a prod build offers no added servers.

Docker uses memory. Stop the services when measuring the app's own CPU and memory (resource budgets).

## 4. Everyday checks

```powershell
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:e2e
pnpm build
```

Run them before every commit. `pnpm format` fixes formatting.

## 5. Packaging

`pnpm --filter @hostbridge/desktop pack:win:preprod` (or `pack:win:prod`) builds the Windows installer with electron-builder; plain `pack:win` refuses to run so a dev build (addresses 127.0.0.1) is never packaged by accident, and `pack:win:dev` makes an unpacked local-only build. It downloads installer tooling on first run. Installers are published as GitHub releases, and the installed app updates itself from there (ADR-0017). Releases up to 1.7.2 are unsigned; the workflow for signed releases is in the repository but its SignPath setup is not finished (ADR-0032). How to release: `.claude/rules/release.md`.

`pack:win` builds the real, hardened app: Electron fuses are set (no run-as-node, no Node env or inspect switches, asar integrity and only-load-from-asar on). Because Playwright attaches through the inspector, which that hardening blocks, the end-to-end test runs against a separate test build with only inspect enabled:

```powershell
pnpm --filter @hostbridge/desktop pack:win:test
$env:HOSTBRIDGE_EXE = "$PWD\apps\desktop\release-test\win-unpacked\HostBridge.exe"
pnpm exec playwright test -c apps/desktop/playwright.config.ts
```

Never ship the `release-test` build. To check the hardening of the real build, read its fuses back (the tool comes with electron-builder): `node node_modules/.pnpm/@electron+fuses@*/node_modules/@electron/fuses/dist/bin.js read --app apps/desktop/release/win-unpacked/HostBridge.exe`.

## 6. Calls, the API and the two-app test

```powershell
pnpm services:up          # Postgres, LiveKit and the API (first time: do all of section 3)
pnpm dev:desktop          # the app; sign in and press "Create room", or enter a code
pnpm test:e2e:call        # two real app instances call each other (starts the API if needed)
```

**Working on the API:** `pnpm services:up` already runs the API in Docker on port 8787. To run it from the source with automatic restart, stop that container first, or the port is taken:

```powershell
docker stop hostbridge-api-1
```

```powershell
pnpm dev:api
```

LiveKit reports joins and leaves to the Docker API only, so while it is stopped, things that depend on those reports (such as when an empty room ends) can be wrong. `pnpm services:up` starts it again.

Open a second copy of the app with its own user-data folder (the app allows only one instance per folder). After `pnpm build`, start each copy in its own terminal:

```powershell
pnpm --filter @hostbridge/desktop exec electron . --user-data-dir="$env:TEMP\hostbridge-a"
pnpm --filter @hostbridge/desktop exec electron . --user-data-dir="$env:TEMP\hostbridge-b"
```

Sign in and press "Create room" in one, then enter that code in the other. Use headphones for a real call on one PC (echo). Opt-in extras, run from the repository root:

```powershell
$env:HOSTBRIDGE_MEASURE = "1"; pnpm exec playwright test -c apps/desktop/playwright.call.config.ts measure      # resource numbers
$env:HOSTBRIDGE_SCREENSHOTS = "1"; pnpm exec playwright test -c apps/desktop/playwright.call.config.ts screenshots   # for /ui-review
```

Do not run the build or tests from a shell whose current folder is inside `apps/desktop/out`: Windows locks it and the build fails with `EPERM`. API and desktop addresses are build-time values (`MAIN_VITE_API_URL`, `MAIN_VITE_LIVEKIT_URL`); without them the app uses the local services only. The API needs `DATABASE_URL` and `JWT_SECRET` (created by `pnpm setup:env`); register, login, room and token routes are rate limited in Postgres. Integration tests: `pnpm --filter @hostbridge/api test:int` (Docker Postgres and LiveKit running). In production `ALLOWED_ORIGINS` must be set explicitly.

## 7. Dependency audit

`pnpm audit:deps` checks the whole dependency tree (not only direct packages). On 2026-12-02 it found 19 advisories inside electron-builder's build tooling (`tar` and `minimatch`). The `overrides` in `pnpm-workspace.yaml` raise `tar` and one `minimatch` to patched versions and packaging was re-tested with them (`pack:win` and the smoke test on the packaged app). **Two moderate `minimatch` advisories remain** (denial of service in build tooling only, not shipped in the app). Remove the overrides once electron-builder ships fixes.

## 8. Troubleshooting

| Problem | Likely cause and fix |
|---|---|
| `pnpm` scripts fail with "not recognized" paths | pnpm was installed without its install script. Re-run the pnpm install command above |
| `pnpm audit:deps` reports moderate findings | Known and recorded in section 7; CI fails only on high or critical |
| `ERR_PNPM_IGNORED_BUILDS` | A dependency wants an install script not listed in `allowBuilds`. Review it, then set it to `true` or `false` in `pnpm-workspace.yaml` |
| `docker compose` cannot connect | Docker Desktop is not running |
| Creating an account or a room fails on a new setup | The database tables are missing. Run `pnpm --filter @hostbridge/api db:migrate` |
| `pnpm dev:api` says port 8787 is in use | The API already runs in Docker. Use that one, or stop it first (section 6) |
| Port 5432, 7880, 7881 or 7882 already in use | Another program uses it; stop that program or change the port in `docker-compose.yml` |
| The app window is not in the taskbar | By design (`skipTaskbar`). Press `Ctrl+\` to hide or show it (changeable in Settings > Keyboard shortcuts) |
