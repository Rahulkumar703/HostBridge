# HostBridge

A lightweight Windows desktop app for voice calls, video calls and multi-person screen sharing, built for a small user base. It stays out of the way: it opens from the Start Menu, has no taskbar entry or tray icon, and can be hidden and restored with one key.

> **Status: foundation only.** The project skeleton, secure Electron setup, tooling, tests and local services are in place. Calls, rooms, accounts, screen sharing and shortcuts are **not built yet**. See [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md).

## Stack

Electron 45 + React 19 + TypeScript 6 (desktop), Hono (API), LiveKit (media, self-hosted), Postgres 18 (Neon in production, Docker locally), pnpm workspaces. Exact versions and reasons: [`docs/architecture/TECHNOLOGY_SELECTION.md`](docs/architecture/TECHNOLOGY_SELECTION.md).

## Quick start (Windows 10 2004+ or Windows 11)

Prerequisites: Node.js **24.23.0 or newer 24.x**, pnpm **12.23.0**, Docker Desktop (only for local services). Full steps: [`docs/development/SETUP.md`](docs/development/SETUP.md).

```powershell
pnpm install
pnpm dev:desktop
```

## Scripts

| Command                                                                    | What it does                            |
| -------------------------------------------------------------------------- | --------------------------------------- |
| `pnpm dev:desktop`                                                         | Run the Electron app in development     |
| `pnpm dev:api`                                                             | Run the API on `http://127.0.0.1:8787`  |
| `pnpm typecheck` / `pnpm lint` / `pnpm format:check`                       | Static checks                           |
| `pnpm test`                                                                | Unit and component tests                |
| `pnpm test:e2e`                                                            | Build, then run the Electron smoke test |
| `pnpm build`                                                               | Production build of every package       |
| `pnpm services:up` / `services:stop` / `services:status` / `services:logs` | Local Postgres and LiveKit in Docker    |
| `pnpm audit:deps`                                                          | Dependency vulnerability audit          |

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
