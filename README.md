# HostBridge

A lightweight Windows desktop app for voice calls, video calls and multi-person screen sharing, built for a small user base. It stays out of the way: it opens from the Start Menu, has no taskbar entry or tray icon, and can be hidden and restored with one key.

> **Status:** local use works end to end: accounts, rooms, voice and video calls, up to 3 simultaneous screen shares, owner controls, Settings, hide-from-capture toggle and a remappable hide/show key. Not done yet: installer, auto-update, internet deployment, speech-to-text and the in-app browser. Details: [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md).

## Stack

Electron 45 + React 19 + TypeScript 6 (desktop), Hono (API), LiveKit (media, self-hosted), Postgres 18 (Docker locally), pnpm workspaces. Exact versions and reasons: [`docs/architecture/TECHNOLOGY_SELECTION.md`](docs/architecture/TECHNOLOGY_SELECTION.md).

## Setup guide (Windows 10 2004+ or Windows 11)

**1. Install the tools**

| Tool           | Version                     | Check                                    |
| -------------- | --------------------------- | ---------------------------------------- |
| Node.js        | 24.23.0 or newer 24.x       | `node --version`                         |
| pnpm           | 12.23.0                     | `pnpm --version`                         |
| Git            | any recent                  | `git --version`                          |
| Docker Desktop | running (Postgres, LiveKit) | `docker info` must show a server version |

```powershell
npm install -g --allow-scripts=pnpm pnpm@12.23.0
```

**2. Get the code and install dependencies**

```powershell
git clone https://github.com/Rahulkumar703/HostBridge.git
cd HostBridge
pnpm install
```

The first run also downloads the Electron binary (about 360 MB), so it needs internet and takes longer.

**3. Create the local settings (once)**

```powershell
pnpm setup:env
```

This creates `infrastructure/.env` (database password, LiveKit key and secret) and `apps/api/.env.local` (API secrets) with random values. Both files are git-ignored and never printed. Never commit them.

**4. Start the local services (Docker Desktop must be running)**

```powershell
pnpm services:up
pnpm services:status
```

Postgres listens on `127.0.0.1:5432` and LiveKit on `127.0.0.1:7880` (media on `7881/tcp` and `7882/udp`). The database tables are applied by the API setup described in [`docs/development/SETUP.md`](docs/development/SETUP.md) section 6.

**5. Start the API and the app (two terminals)**

```powershell
pnpm dev:api
```

```powershell
pnpm dev:desktop
```

The API runs on `http://127.0.0.1:8787`. In the app, register or sign in, press **Create room** and share the room code. Without an account you can still join a room with its code as a guest.

**6. Try a call on one PC with two windows**

Build once, then start each window in its own terminal with its own data folder (the app allows one instance per folder):

```powershell
pnpm build
pnpm --filter @hostbridge/desktop exec electron . --user-data-dir="$env:TEMP\hostbridge-a"
pnpm --filter @hostbridge/desktop exec electron . --user-data-dir="$env:TEMP\hostbridge-b"
```

Use headphones on one PC, otherwise you hear an echo.

**Stop everything:** close the app, press Ctrl+C in the API terminal, then `pnpm services:stop` (data is kept).

### Testing with other people

The local services listen on `127.0.0.1` only. That means **each person's own copy of the stack is a separate world**: two people who each run Docker, the API and the app on their own PC cannot join the same room. Calls between two PCs need one server both can reach (a reachable LiveKit with the right public address and open media ports, plus the API, and the app built with `MAIN_VITE_API_URL` and `MAIN_VITE_LIVEKIT_URL` pointing at it). That internet test setup is planned but **not done or tested yet** (see [`docs/planning/PROGRESS_2026-12-03.md`](docs/planning/PROGRESS_2026-12-03.md)). What has been tested is several app windows on one PC, including 4 windows and 3 simultaneous screen shares.

### Using the app

- **Screen share:** press the share button, pick a screen or window. When someone starts sharing you get a short notice; click their tile in the participants strip to pin their screen, click it again to hide it. At most 3 people share and you can watch 2 at a time.
- **Hide from screen capture:** on by default (Settings, Window, Privacy). The small shield next to the gear shows **Hidden** (green) or **Visible** (red).
- **Hide or show the window:** Ctrl+\ by default; change it under Settings, Key mapping.
- **Settings:** audio and video devices, resolution, profile, your rooms, room controls (owner), key mapping.

### Troubleshooting

| Problem                                            | Fix                                                                              |
| -------------------------------------------------- | -------------------------------------------------------------------------------- |
| `docker compose` cannot connect                    | Start Docker Desktop and wait until it is running                                |
| Port 5432, 7880, 7881 or 7882 busy                 | Stop the other program or change the port in `infrastructure/docker-compose.yml` |
| Changes to the preload or main process do not show | Quit the app fully and start it again (hot reload does not reload them)          |
| `ERR_PNPM_IGNORED_BUILDS`                          | Review the dependency, then set it in `allowBuilds` in `pnpm-workspace.yaml`     |
| Build fails with `EPERM`                           | Do not run it from a shell whose folder is inside `apps/desktop/out`             |

More: [`docs/development/SETUP.md`](docs/development/SETUP.md).

## Scripts

| Command                                                                    | What it does                                 |
| -------------------------------------------------------------------------- | -------------------------------------------- |
| `pnpm dev:desktop`                                                         | Run the Electron app in development          |
| `pnpm dev:api`                                                             | Run the API on `http://127.0.0.1:8787`       |
| `pnpm typecheck` / `pnpm lint` / `pnpm format:check`                       | Static checks                                |
| `pnpm test`                                                                | Unit and component tests                     |
| `pnpm test:e2e`                                                            | Build, then run the Electron smoke test      |
| `pnpm test:e2e:call`                                                       | Two or more real app windows on real LiveKit |
| `pnpm build`                                                               | Production build of every package            |
| `pnpm services:up` / `services:stop` / `services:status` / `services:logs` | Local Postgres and LiveKit in Docker         |
| `pnpm audit:deps`                                                          | Dependency vulnerability audit               |

## Repository layout

```
apps/desktop      Electron app (main, preload, renderer)
apps/api          Hono API
packages/shared   Zod schemas, types and IPC contracts shared by both
infrastructure    Docker Compose for local services
docs              Product, architecture, decisions (ADRs), planning, development
.claude           Claude Code agents, rules, skills and settings for this project
requirement.md    Original requirements (never edited)
```

## Security defaults

`contextIsolation` on, `nodeIntegration` off, `sandbox` on, strict Content-Security-Policy, permission requests denied except camera, microphone and screen capture for the app's own pages, navigation locked to the app, validated IPC, no secrets in the repository. Details: [`docs/architecture/SECURITY_ARCHITECTURE.md`](docs/architecture/SECURITY_ARCHITECTURE.md).

Capture exclusion (`setContentProtection`) is a privacy feature, on by default and switchable. It is not meant to evade exam proctoring, workplace monitoring or anti-cheat systems.

## Documentation

- **Start here: [`docs/HANDOVER.md`](docs/HANDOVER.md)** (state of the project, how to work, what to do next)
- Requirements: [`requirement.md`](requirement.md), [`docs/product/`](docs/product/)
- Architecture: [`docs/architecture/`](docs/architecture/), decisions in [`docs/architecture/decisions/`](docs/architecture/decisions/)
- Contributing conventions: Conventional Commits, feature branches, no force-push; see [`.claude/rules/git-workflow.md`](.claude/rules/git-workflow.md)
