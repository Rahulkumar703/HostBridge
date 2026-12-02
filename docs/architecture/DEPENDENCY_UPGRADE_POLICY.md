# HostBridge: Dependency Upgrade Policy

_Written 2026-12-02. Applies once dependencies are approved and installed (Phase E/F). Technology choices and exact versions: `TECHNOLOGY_SELECTION.md`._

## 1. Rules

1. **Exact versions only.** No `^` or `~` ranges in `package.json`; `pnpm-lock.yaml` is committed. Builds are reproducible.
2. **No new dependency without approval.** Every addition needs: why it is needed, alternatives, maintenance status, license, known advisories. It gets a line in `TECHNOLOGY_SELECTION.md` (and an ADR if significant).
3. **Version choice:** pick the newest release that is about 7 days old or more, unless a newer release fixes a security problem that affects us.
4. **Never use `@latest` blindly.** Read the release notes and the package's published `engines` and peer ranges first; confirm against official docs (Context7 first).
5. **No deprecated packages, no experimental APIs** unless an ADR justifies it (example: Playwright's Electron support, accepted with a manual fallback).
6. **Humans approve every install, update and removal** (permission rules already ask).
7. **Audit the whole tree, not only direct packages** (`pnpm audit`). An `overrides` entry to patch a transitive package is allowed only with a comment saying why and when to remove it, and the affected feature must be re-tested.

## 2. Cadence

| What | When | How |
|---|---|---|
| Security advisories | `pnpm audit` in CI on every pull request; weekly check on `main` | Critical or high advisories: fix or record an accepted risk within days |
| Electron | New stable major about every 8 weeks; only the latest three majors are supported | Move to the newest major within about 4 weeks of its release; patch updates monthly. Never stay on an unsupported line |
| Node.js | Stay on an LTS line | Update patch releases monthly; change major only when Electron's embedded Node major changes or the LTS line nears end of life |
| LiveKit server | Patch releases every few weeks | Update the self-hosted server and `livekit-client` / `livekit-server-sdk` together; test a call after each update |
| Other dependencies | Monthly batch | One reviewed pull request per batch; group by area |
| Major versions | As needed | Separate pull request, release notes read, migration noted in an ADR when it changes behavior |

## 3. Upgrade checklist (each pull request)

1. Read release notes and breaking changes.
2. Check peers and engines (for example TypeScript must stay compatible with typescript-eslint).
3. Run: type check, lint, unit tests; build; for Electron, LiveKit or Vite changes also the integration and E2E tests.
4. Re-run the OSV/`pnpm audit` check on the new versions.
5. Update `TECHNOLOGY_SELECTION.md` (version, date) and note any risk.
6. Never merge dependency changes together with feature work.

## 4. Specific watch items

| Item | Trigger | Action |
|---|---|---|
| TypeScript 7 | typescript-eslint supports TS 7 | Plan a migration pull request |
| Electron 46 and later | Newer stable major released | Evaluate within 4 weeks; the pinned line must always be within the supported three |
| Drizzle 1.0 | Stable release | Evaluate migration separately |
| Playwright Electron API | Leaves experimental | Expand E2E coverage |
| Free-tier plans (Neon, Vercel, any VM) | Before launch and every 6 months | Re-check limits and terms |
| `@node-rs/argon2` | Any Vercel runtime change | Re-test hashing in a function |
| `overrides` in `pnpm-workspace.yaml` (`tar`, `app-builder-lib>minimatch`) | Each electron-builder release | Remove an override once the dependency fixes it; re-test `pack:win` and the packaged-app smoke test after any change |

## 5. Roles

- **Main session (orchestrator):** proposes updates, runs the checklist.
- **`security-auditor` agent:** reviews updates that touch security-sensitive packages (Electron, auth, crypto).
- **You:** approve installs, major upgrades and anything that changes cost.
