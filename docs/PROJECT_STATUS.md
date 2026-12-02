# Project status

_Last updated: 2026-12-02_

## Done
- `requirement.md` saved (original draft v0.1, untouched).
- Phase A audit: repo inspected, tools checked (Node v24.18.0, npm 12.0.2, Git 2.55.0).
- Git repository initialized (`main`), `.gitignore` created. Nothing committed yet.
- Early Claude Code setup: `.claude/settings.json` + safety hook, 6 agents, 3 rules, 3 skills, `CLAUDE.md`, `.mcp.json` (Context7).
- Phase B: `docs/product/` created (PRODUCT_REQUIREMENTS, FEATURE_MATRIX, OPEN_QUESTIONS, ACCEPTANCE_CRITERIA).
- Phase D: `docs/architecture/` SYSTEM, ELECTRON, REALTIME, SECURITY and DATA architecture documents plus 10 ADRs in `decisions/` written (proposed design; Mermaid diagrams not yet rendered or checked; nothing implemented).
- Phase C: `docs/architecture/TECHNOLOGY_SELECTION.md` and `DEPENDENCY_UPGRADE_POLICY.md` written (proposed exact versions; all OSV checks clean; nothing installed). Key findings: pin TypeScript 6.0.3 (not 7), electron-builder (not Forge), LiveKit over mediasoup, Node 24 LTS.

## In progress
- Decisions recorded (2026-12-02): D-02 no indicator needed while the window is hidden (overrides original §4.6/§9 wording); D-03 one remappable toggle key hides and restores the window, and "hide from capture" is a separate UI setting.
- Waiting on the remaining P0 answers (Q-05 to Q-07). D-04: hide from capture is on by default. D-05: pnpm (not installed yet). D-06: no tray. D-07: LiveKit self-hosted (VM provider not chosen). D-08: guests may join without an account. D-09: room owner can remove participants and end the room. D-10: join links are app links. D-11: scale limits confirmed (8 per room, 3 sharers). before Phase D.

## Next
- D-12 (2026-12-02): local DB and external services run in Docker (ADR-0011); Postgres driver changed to `pg`. Docker CLI and Compose are installed but the Docker daemon was not running (start Docker Desktop).
- Phase E approval package written: `docs/planning/PHASE_E_APPROVAL_PACKAGE.md`.
- **Approved by you (2026-12-02): folder structure, dependency list with exact versions (including `pg` instead of the Neon driver), and the install commands (Node 24.23.0, pnpm 12.23.0, Docker images).** Each install command is still shown and approved when it is run in Phase F.
- ADR-0003 confirmed (2026-12-02): self-hosted LiveKit.
- ADR-0010 decided (2026-12-02): API on Vercel first, built portable (Hono on plain Node) so a move to the VM stays cheap. Revisit if the app becomes commercial (Hobby is non-commercial only).
- R-08 (rotate or lock room) declined for v1 (2026-12-02); guest removal stays best-effort, risk accepted.
- Room code approved (2026-12-02): 10 characters from a 31-symbol alphabet; expires after 24 h, when the owner ends it, or 2 h after the last participant leaves.
- **Phase F bootstrap done (2026-12-02), verified by real runs:** pnpm workspace (`apps/desktop`, `apps/api`, `packages/shared`), secure Electron skeleton (isolation, sandbox, CSP, permission and navigation rules, validated IPC, app:// origin, single instance, no tray, capture exclusion on by default), health-only Hono API, Docker Compose for Postgres 18.6 and LiveKit v1.13.11 (both started and answered), tooling, CI workflow file, README and `docs/development/SETUP.md`. Results: type check, lint, format check clean; 50 unit tests pass (11 shared, 2 API, 37 desktop); 4 end-to-end tests pass against both the dev build and the packaged `HostBridge.exe`; production build and `pack:win` work; a clean-copy install from the lockfile passes everything; `pnpm audit` at CI level (high) passes.
- Findings in Phase F: (1) `pnpm audit` found 19 advisories in electron-builder's transitive `tar`/`minimatch`; high ones fixed by `overrides`, 2 moderate remain (build tooling). My earlier OSV check had only covered direct packages. (2) Electron 45 has no install script and downloads its binary on first use. (3) The renderer bundle was unminified (567 kB); now minified (220 kB).
- Not yet done: CI has never run (no GitHub remote); no app icon; no code signing; installer (NSIS) not built, only the unpacked app; `connect-src` in the CSP must be extended for API and LiveKit; feature work (M1 onward) not started. Supporting dependencies deferred until used: livekit-client, livekit-server-sdk, drizzle, pg, jose, argon2, pino, react-query (all still approved at their pinned versions).
- **Phase G done (2026-12-02), committed as `a1ca381`:** 7 path-scoped rules (electron-security, typescript, react, backend, realtime, testing, performance), 6 skills (implement-feature, security-audit, test-feature, performance-audit, release-check, dependency-audit), 3 new hooks (format edited file, end-of-turn type check only when TypeScript changed, PreCompact instructions), extended permissions (pnpm scripts and read-only Docker allowed; Docker pull/down/run/exec/volume/system and installs ask; `.env` and secrets denied anywhere), `docs/development/MODEL_POLICY.md` and `DOCUMENTATION_RESEARCH.md`. A scripted test of 48 checks passed (hooks with real inputs, including a deliberate type error; skill, agent and rule file structure). **Not yet verified:** the hooks firing inside the live Claude Code harness, and that the model aliases resolve when agents are called (Phase H).
- **Phase H done (2026-12-02), committed as `b899478`:** live validation. All six agents were called once: `architect` and `security-auditor` report Opus 5.5 with read-only tools; `electron-engineer`, `frontend-engineer`, `realtime-engineer`, `qa-performance-engineer` report Sonnet 5.5 with edit tools (aliases resolve). The `documentation-research` skill ran live and Context7 answered. The audit and test skills (`security-audit`, `test-feature`, `performance-audit`, `release-check`, `dependency-audit`, `implement-feature`) can only be started by you typing `/name`; their file structure is validated, their runs are not yet seen. The PostToolUse format hook fired live. Independent Opus security review of the skeleton: pass with fixes; fixed fuses, window-open handler, redirect guards (and deprecated event form), IPC registration order; verified capture is not granted without a picker; added E2E for effective web preferences, no new windows, no capture. Full suite green: format, lint, type check, 50 unit tests, build, 6 E2E (dev build and test-packaged exe), audit at CI level, 48 hook/config checks, 26 security-scan checks, fuses read back from the hardened exe which launches. See `docs/security/BASELINE_VERIFICATION.md`.
- Phase H findings: lint broke after Phase G (hook scripts linted as app code; `.claude/**` now excluded); electron-builder `protocols` is macOS only, so the `hostbridge://` scheme must be registered at runtime and cleaned up on uninstall (docs and config corrected, not yet tested with a real install); `pnpm audit` residual: 2 moderate.
- **Phase I done (2026-12-02):** `docs/HANDOVER.md` written (structure, installed versions, decisions, agent and skill guide, results, manual to-do list, open questions by milestone, M1 plan). **Setup phases A to I are complete.** Next: Milestone M1 (first real call) starting with `/plan-feature M1`.
- Baseline committed locally (2026-12-02): `aba5aad` on `main`, 43 files, nothing pushed (no remote). All decisions needed before Phase F are made.
- (Old list, all decided:) R-08 rotate/lock room, room code length and expiry, baseline commit.
- Review `TECHNOLOGY_SELECTION.md` and the Phase D documents (proposals only; approval comes in Phase E).
- Phase E approval gate: folder structure, exact versions, install commands (pnpm, Node patch), external services and costs (VM, domain, TLS, Neon, Vercel), Claude Code configuration. Decisions needed there: ADR-0010 (API hosting), ADR-0003 (LiveKit confirmation), R-08 (rotate or lock room), room code length and expiry.
- Phase D: architecture documents and ADRs.
- Phase E: approval gate (structure, versions, costs, Claude Code config) before any install.
- Later: stack-specific rules, remaining skills, formatting and test hooks.

## Open decisions (details in `docs/product/OPEN_QUESTIONS.md`)
- All P0 questions answered. Still validated later: media server software (Q-05, Phase C); room code length and expiry (Q-06, proposed in Phase D).
- Still open, needed by milestones: Q-08 to Q-18, Q-20 (see `OPEN_QUESTIONS.md`).
- Recommended, not yet approved: R-01 to R-07 in `PRODUCT_REQUIREMENTS.md`.

## Blockers
- None for Phase C. Phase D needs the P0 answers.
