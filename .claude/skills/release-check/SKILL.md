---
name: release-check
description: Run the full pre-release verification for HostBridge and produce a go or no-go report. Use before any release or beta build. Never publishes anything.
disable-model-invocation: true
argument-hint: '<version or milestone>'
---

Release check for: $ARGUMENTS

Run each step, quote the real result, and mark failures clearly. Do not publish, tag, push or deploy; the user does that.

1. **Working tree:** `git status` clean or explained; branch and last commit noted.
2. **Install is reproducible:** `pnpm install --frozen-lockfile` succeeds.
3. **Static and tests:** `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm build`.
4. **Desktop:** `pnpm test:e2e` (dev build), then `pnpm --filter @hostbridge/desktop pack:win:test` and the same smoke test against that packaged exe (`HOSTBRIDGE_EXE`, see `docs/development/SETUP.md`), then the real installer build with an explicit mode (`pack:win:preprod` or `pack:win:prod`; plain `pack:win` now refuses to run, and `pack:win:dev` and `pack:win:test` are never released). Read the fuses back with `@electron/fuses read --app <win-unpacked exe>` and launch the installed exe once to confirm the window appears. **Refuse (NO-GO) any installer built in dev mode or whose API or LiveKit address is loopback/localhost**: confirm the installer folder is `release-preprod` or `release-prod` and that `check-build-env` passed.
5. **Dependencies:** `pnpm audit:deps` (CI level) and the full `pnpm audit`; list remaining findings and confirm overrides are still needed.
6. **Security:** run the `security-audit` skill and attach its checklist status (`SECURITY_ARCHITECTURE.md` section 9).
7. **Performance:** run the `performance-audit` skill for the budget scenarios; list deviations (NFR-07 requires them to be accepted by the user).
8. **Acceptance criteria:** go through `docs/product/ACCEPTANCE_CRITERIA.md`, mark each met with evidence, not met, or not tested. Clean Windows 10 and 11 install tests are manual: list as pending if not done.
9. **Docs:** status file, ADRs and `SETUP.md` match reality; known issues listed.
10. **Secrets:** confirm no secrets or `.env` in the repository or installer (`git ls-files`, scan the package contents).

**Output:** a table of steps with pass/fail and evidence, open risks, and a clear GO / NO-GO with reasons. Releases with missed budgets or open critical security items are NO-GO unless the user accepts the deviation in writing.
