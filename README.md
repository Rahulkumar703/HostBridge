# HostBridge

A lightweight Windows desktop app for voice calls, video calls and multi-person screen sharing, built for a small user base. It stays out of the way: it opens from the Start Menu, has no taskbar entry or tray icon, and can be hidden and restored with one key.

> **Status:** the Windows app works, for a small group over a private network (Tailscale). It has accounts, rooms, voice and video calls, up to 3 screen shares at once, messages, subtitles, admin controls, a built-in browser with ChatGPT (from 1.8.0), an installer and updates. An Android app is in a first version. Not done yet: a public internet server and signed installers. Details: [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md).

## Use the app

You only need the installer, not the setup guide below.

1. Open the [latest release](https://github.com/Rahulkumar703/HostBridge/releases/latest) and download `HostBridge-Setup-<version>.exe`.
2. Run it. It installs for your Windows user only and adds HostBridge to the Start Menu. Releases up to 1.8.1 are not signed, so Windows may warn you first.
3. The app needs a HostBridge server. Ask the person who runs yours how to reach it (for the test server: install [Tailscale](https://tailscale.com/download) and join their network).

How everything works, with all the shortcuts: **[user guide](docs/USER_GUIDE.md)**.

## Stack

Electron 45 + React 19 + TypeScript 6 (desktop), Hono (API), LiveKit (media, self-hosted), Postgres 18 (Docker locally), pnpm workspaces. Exact versions and reasons: [`docs/architecture/TECHNOLOGY_SELECTION.md`](docs/architecture/TECHNOLOGY_SELECTION.md).

## Setup guide for developers (Windows 10 2004+ or Windows 11)

Follow the steps in order, in PowerShell. **Part A** (steps 1 to 6) runs everything on your PC. **Part B** (steps 7 to 11) lets other people call you, and needs part A first. From step 3 on, run every command in the `HostBridge` folder.

You do not have to write any settings file by hand. The commands create them:

| File                           | Created by                          | What is in it                          |
| ------------------------------ | ----------------------------------- | -------------------------------------- |
| `infrastructure/.env`          | `pnpm setup:env` (step 4)           | Database password, LiveKit key         |
| `apps/api/.env.local`          | `pnpm setup:env` (step 4)           | API secrets, database address          |
| `infrastructure/.env.preprod`  | `pnpm host:set` (step 8)            | The address the services listen on     |
| `apps/api/.env.preprod`        | `pnpm host:set` (step 8)            | The address for an API run from source |
| `apps/desktop/.env.preprod`    | `pnpm host:set` (step 8)            | The server address built into the app  |
| `apps/api/.env.preprod.docker` | `pnpm services:up:preprod` (step 9) | Separate secrets for the shared server |

All of them are git-ignored. Never commit or share them.

### Part A: run it on your PC

**Step 1. Install the tools**

| Tool                                                              | Version               | Check                                    |
| ----------------------------------------------------------------- | --------------------- | ---------------------------------------- |
| [Git](https://git-scm.com/downloads)                              | any recent            | `git --version`                          |
| [Node.js](https://nodejs.org/en/download)                         | 24.23.0 or newer 24.x | `node --version`                         |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | any recent            | `docker info` must show a server version |

Then install pnpm:

```powershell
npm install -g --allow-scripts=pnpm pnpm@12.23.0
```

**Step 2. Get the code**

```powershell
git clone https://github.com/Rahulkumar703/HostBridge.git
```

```powershell
cd HostBridge
```

**Step 3. Install the dependencies**

```powershell
pnpm install
```

**Step 4. Create the settings files (env)**

```powershell
pnpm setup:env
```

It fills in random passwords and keys, and does not show them. Running it again keeps what is there.

**Step 5. Start the services**

Start Docker Desktop and wait until it is running. Then:

```powershell
pnpm services:up
```

The first time takes a few minutes. It starts the database (Postgres), the call server (LiveKit) and the API. The API creates the database tables by itself, and updates them each time it starts. Check that all three are listed as running:

```powershell
pnpm services:status
```

**Step 6. Start the app**

```powershell
pnpm dev:desktop
```

The first start also downloads Electron (about 360 MB). In the app, choose **Sign in to create rooms**, then **Create an account**, and press **Create room**. If you see your room, the setup works.

### Part B: let other people call you

In part A only your own PC can reach the services. Here your PC becomes the server for your group, over the private network Tailscale. This setup is called "preprod". A server on the public internet is not set up yet.

**Step 7. Install Tailscale**

Install [Tailscale](https://tailscale.com/download) on your PC and sign in. This must show an address that starts with `100.`:

```powershell
tailscale ip -4
```

**Step 8. Set the host address**

```powershell
pnpm host:set
```

It finds your Tailscale address and writes it into the three `.env.preprod` files. To use another address, add it: `pnpm host:set 100.64.0.5`.

**Step 9. Start the services for other people**

```powershell
pnpm services:up:preprod
```

This replaces the services of step 5 and uses the same database, so your accounts and rooms stay. Now open `http://<your address>:8787/health` in a browser, on your PC and on another PC in your Tailscale network. Both must get an answer. If only the other PC gets none, check Windows Firewall on your PC.

**Step 10. Build the installer**

```powershell
pnpm --filter @hostbridge/desktop pack:win:preprod
```

The installer is `apps/desktop/release-preprod/HostBridge-Setup-<version>.exe`, with your address built in. Use this app on your own PC too: `pnpm dev:desktop` only works with the services of part A.

**Step 11. Connect the others**

Each person installs Tailscale, joins your Tailscale network, and installs the file from step 10. Create a room and send them the code. Your PC, Docker Desktop and Tailscale must be on during the call.

If they already have HostBridge from the [releases](https://github.com/Rahulkumar703/HostBridge/releases), they can add your address under **Settings > Server** instead.

### Every day

| I want to                            | Do this                                                             |
| ------------------------------------ | ------------------------------------------------------------------- |
| Work on my PC only                   | Start Docker Desktop, `pnpm services:up`, `pnpm dev:desktop`        |
| Run the server for others            | Start Tailscale and Docker Desktop, then `pnpm services:up:preprod` |
| Use a new Tailscale address          | Steps 8 to 11 again                                                 |
| Stop the services (the data is kept) | `pnpm services:stop`                                                |

**After you get new code** (`git pull`), with the services running:

1. `pnpm install`
2. `pnpm services:up`, or `pnpm services:up:preprod` if you run the server for others

### Optional: try a call on one PC with two windows

With the services of part A running, build once:

```powershell
pnpm build
```

Then start each window in its own terminal. Each needs its own data folder:

```powershell
pnpm --filter @hostbridge/desktop exec electron . --user-data-dir="$env:TEMP\hostbridge-a"
```

```powershell
pnpm --filter @hostbridge/desktop exec electron . --user-data-dir="$env:TEMP\hostbridge-b"
```

Use headphones, otherwise you hear an echo.

To change the API itself, run it from the source instead of Docker: see [`docs/development/SETUP.md`](docs/development/SETUP.md) section 6.

### Troubleshooting

| Problem                                            | Fix                                                                                                                    |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `infrastructure/.env is missing`                   | Run `pnpm setup:env` (step 4)                                                                                          |
| `infrastructure/.env.preprod is missing`           | Run `pnpm host:set` (step 8)                                                                                           |
| `host:set` finds no address                        | Start Tailscale and sign in (step 7), or give the address yourself                                                     |
| `services:up:preprod` cannot use the address       | Tailscale is off, or your address changed: start it, or repeat step 8                                                  |
| The shared server runs, but nobody can reach it    | Docker started before Tailscale. Start Tailscale, then run `pnpm services:stop:preprod` and `pnpm services:up:preprod` |
| `docker compose` cannot connect                    | Start Docker Desktop and wait until it is running                                                                      |
| The app shows the server as Offline                | Read why: `docker logs hostbridge-api-1 --tail 20`                                                                     |
| The API log says `password authentication failed`  | The settings file was made again, but the database keeps its first password: see below the table                       |
| `pnpm dev:api` says port 8787 is in use            | The API already runs in Docker (`pnpm services:up`); use that one                                                      |
| Port 5432, 7880, 7881 or 7882 busy                 | Stop the other program or change the port in `infrastructure/docker-compose.yml`                                       |
| Changes to the preload or main process do not show | Quit the app fully and start it again (hot reload does not reload them)                                                |
| `ERR_PNPM_IGNORED_BUILDS`                          | Review the dependency, then set it in `allowBuilds` in `pnpm-workspace.yaml`                                           |
| Build fails with `EPERM`                           | Do not run it from a shell whose folder is inside `apps/desktop/out`                                                   |

**`password authentication failed`:** this gives the database the password that is in your settings file now. Accounts, rooms and messages stay.

```powershell
"ALTER ROLE hostbridge PASSWORD :'pw';" | docker exec -i hostbridge-postgres-1 sh -c 'psql -U hostbridge -d hostbridge -v pw=$POSTGRES_PASSWORD'
```

It answers `ALTER ROLE`. Then restart the API: `docker restart hostbridge-api-1`.

More: [`docs/development/SETUP.md`](docs/development/SETUP.md).

## Scripts

| Command                                                                    | What it does                                             |
| -------------------------------------------------------------------------- | -------------------------------------------------------- |
| `pnpm dev:desktop`                                                         | Run the Electron app in development                      |
| `pnpm setup:env`                                                           | Create the settings files (step 4)                       |
| `pnpm host:set [address]`                                                  | Write the server address into the preprod files (step 8) |
| `pnpm services:up:preprod`                                                 | The services for other people, over Tailscale            |
| `pnpm --filter @hostbridge/desktop pack:win:preprod`                       | Build the installer                                      |
| `pnpm dev:api`                                                             | Run the API from the source, not in Docker               |
| `pnpm typecheck` / `pnpm lint` / `pnpm format:check`                       | Static checks                                            |
| `pnpm test`                                                                | Unit and component tests                                 |
| `pnpm test:e2e`                                                            | Build, then run the Electron smoke test                  |
| `pnpm test:e2e:call`                                                       | Two or more real app windows on real LiveKit             |
| `pnpm build`                                                               | Production build of every package                        |
| `pnpm services:up` / `services:stop` / `services:status` / `services:logs` | Local Postgres, LiveKit and API in Docker                |
| `pnpm audit:deps`                                                          | Dependency vulnerability audit                           |

## Repository layout

```
apps/desktop      Electron app (main, preload, renderer)
apps/mobile       Android app (Expo), first version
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

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

- **What is signed:** the Windows installer (`HostBridge-Setup-<version>.exe`) and the program inside it (`HostBridge.exe`), from the GitHub releases of this repository. They are built from this repository's `main` branch by the [Desktop release (signed)](.github/workflows/desktop-release.yml) workflow on GitHub-hosted runners, and nothing built elsewhere is signed. Files from other projects (Electron, sherpa-onnx) are shipped as their authors publish them. How it works: [ADR-0032](docs/architecture/decisions/0032-free-code-signing-signpath.md).
- **Team:** committers and reviewers: [Rahul Kumar](https://github.com/Rahulkumar703). Approvers (approve every signing request): [Rahul Kumar](https://github.com/Rahulkumar703).
- **Updates:** an app from a signed release installs only updates signed by SignPath Foundation. No signed release exists yet: releases up to 1.8.1 are unsigned.
- **What the app does that you should know:** the app hides its own window from screen capture (on by default, switchable in Settings, Window & privacy). It can also stay on top of other windows, change its transparency and let clicks pass through it (low-profile window). It never hides other programs, and it never records anything without the indicator that shows when the microphone, camera or screen share is on.

## Privacy

HostBridge sends no telemetry, and crash reports stay on your PC. Data leaves your PC only as described here:

- **Your HostBridge server** (the API and the LiveKit media server, run by you or your group): your account (email, display name, a password hash), rooms, saved direct messages and room chats, and the calls themselves. The media of a call passes through the LiveKit server and is not stored.
- **Built-in browser and ChatGPT:** websites you open in it get what any browser sends them. Subtitles go to ChatGPT (OpenAI), on your own signed-in account, only when you switch on "Send subtitles to ChatGPT" (off by default).
- **Cloud subtitles (AssemblyAI):** only when you add your own key and choose cloud subtitles (Settings, Subtitles). Then the call audio is sent to AssemblyAI. Local subtitles stay on your PC.
- **Downloads:** update checks and installers from this repository's GitHub releases; speech models from GitHub and Hugging Face when you choose to download them.
- **On your PC:** saved subtitle history is encrypted with Windows' own protection and kept at most 24 hours.

## License

[MIT](LICENSE).

## Documentation

- **Using the app: [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md)**
- Current state and what is next: [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md)
- Developer setup: [`docs/development/SETUP.md`](docs/development/SETUP.md); Android app: [`docs/development/MOBILE.md`](docs/development/MOBILE.md)
- Project history: [`docs/HANDOVER.md`](docs/HANDOVER.md) (written 2026-12-02, does not describe the current app)
- Requirements: [`requirement.md`](requirement.md), [`docs/product/`](docs/product/)
- Architecture: [`docs/architecture/`](docs/architecture/), decisions in [`docs/architecture/decisions/`](docs/architecture/decisions/)
- Contributing conventions: Conventional Commits, feature branches, no force-push; see [`.claude/rules/git-workflow.md`](.claude/rules/git-workflow.md)
