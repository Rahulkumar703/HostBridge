---
name: implement-feature
description: Implement an approved HostBridge feature or change incrementally, with tiered verification. Use after a plan exists and the user approved it.
disable-model-invocation: true
argument-hint: '<feature or plan reference>'
---

Implement: $ARGUMENTS

1. **Check the plan.** There must be an approved plan (see `plan-feature`). If not, stop and ask. Re-read the requirement IDs and the architecture section it cites. Load only the files you need.
2. **Slice the work** into small steps that each leave the repo building. One logical change per commit-sized step.
3. **Implement step by step.** The path-scoped rules in `.claude/rules/` load themselves when you touch matching files; follow them. Use specialist agents only for independent areas, at most 2 or 3 at once, never two on the same files. Agents return short reports, not file dumps.
4. **Verify in tiers**, quoting real output:
   - after each file or step: `pnpm format` is automatic; run the affected package's `typecheck` and its tests;
   - when a module is done: `pnpm test`;
   - when the feature is done: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test:e2e`.
5. **Stop and ask** before: a new dependency, a migration, a change to security defaults, anything outward-facing (push, deploy, publish), or a design change that conflicts with an ADR.
6. **Review:** for security-relevant or performance-relevant changes, run `security-audit` or `performance-audit`.
7. **Document:** update the affected architecture doc or ADR, `docs/PROJECT_STATUS.md`, and the traceability in `docs/product/FEATURE_MATRIX.md`.
8. **Report** (short): what changed (files), test results with commands, deviations from the plan, risks, next step. Do not commit unless asked.
