# HostBridge

Windows-first desktop app for voice calls, video calls and multi-person screen sharing, for a small user base (under 100 users). Low CPU, memory and bandwidth; runs unobtrusively (Start Menu launch, shortcut hide/show).

**Source of truth:** `requirement.md` (never overwrite). Detailed specs go in `docs/product/`. Current progress: `docs/PROJECT_STATUS.md`. Overview of everything and how to work: `docs/HANDOVER.md`.

## Status

Foundation built (setup Phase F). Stack and exact versions: `docs/architecture/TECHNOLOGY_SELECTION.md`; design: `docs/architecture/`; decisions: ADRs. Code so far is only the secure Electron skeleton, a health-only API and the shared package; calls, rooms, accounts and screen share are **not built**. Commands: `pnpm typecheck | lint | format:check | test | test:e2e | build`, local services `pnpm services:up|stop|status`. Setup: `docs/development/SETUP.md`. Package manager: pnpm (decision D-05; not installed yet). Local services (Postgres, LiveKit) run in Docker Compose (decision D-12, `infrastructure/`); the app and API run on the host.

## Architecture boundaries

- Electron main (privileged) / preload (typed bridge only) / renderer (React, no Node).
- Privileged APIs never appear in React components.
- Shared types and schemas live in `packages/shared`.
- Media never passes through the API host; the API only issues scoped tokens.

## Workflow

Understand -> Research -> Plan -> Approve -> Implement -> Verify -> Review -> Document -> Report.
- Check current official docs (Context7) before using any library or API. Never guess versions.
- Ask the user before: new dependencies, major architecture changes, new infrastructure or costs, publishing or deploying.
- Main session is the orchestrator. Use agents in `.claude/agents/`, at most 2-3 in parallel, never two editing the same files. Agents return short reports, not file dumps.
- Verify in tiers: file edit -> format and targeted check; module done -> unit tests; feature done -> integration and E2E; release -> full suite. Never claim a test passed without running it.

## Models

Opus: architecture and critical security review. Sonnet: orchestration and normal implementation. Haiku: simple exploration and routine docs. Models are aliases set in each agent file's `model:` line. Routing is chosen by the main session or user, not automatic. Details, agent matrix and token practices: `docs/development/MODEL_POLICY.md`.

## Skills (you invoke them with `/name`)

`plan-feature`, `implement-feature`, `architecture-review`, `security-audit`, `test-feature`, `performance-audit`, `documentation-research`, `release-check`, `dependency-audit`. Research rules: `docs/development/DOCUMENTATION_RESEARCH.md`.

## Hooks (automatic, in `.claude/settings.json`)

Dangerous Bash commands are blocked; edited files are formatted with Prettier; at the end of a turn a type check runs only if TypeScript changed; compaction is told what to keep. Heavier checks (unit, E2E, audit) are run on purpose, not by hooks.

## Security (always)

`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; validate all IPC; no secrets in the repo or installer; visible indicator while mic, camera or screen share is active; no hidden capture, no impersonating system processes.

## Conventions

Conventional Commits, feature branches, no push or amend without approval (see `.claude/rules/git-workflow.md`). Scoped rules live in `.claude/rules/`; skills in `.claude/skills/`.

## Definition of done

Meets its requirement IDs and acceptance criteria, tests run with real output, lint and type checks pass, security-relevant changes reviewed, docs and ADRs updated, status file updated.
