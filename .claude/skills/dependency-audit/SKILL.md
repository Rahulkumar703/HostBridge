---
name: dependency-audit
description: Audit HostBridge dependencies for vulnerabilities, deprecations and available updates against the upgrade policy, and propose updates without installing them. Use monthly, before releases, and when a new advisory appears.
disable-model-invocation: true
argument-hint: '<optional package or area>'
---

Dependency audit: $ARGUMENTS

Policy: `docs/architecture/DEPENDENCY_UPGRADE_POLICY.md`. This skill reads and reports; it never installs, updates or removes anything.

1. **Vulnerabilities, whole tree:** `pnpm audit` (summarize by package, severity, fix version and which top-level dependency pulls it in). Compare with the overrides in `pnpm-workspace.yaml`; say which are still needed.
2. **Outdated:** `pnpm outdated -r`. For each candidate, check release date (apply the 7-day rule), the `engines` and peer ranges, release notes and breaking changes via Context7 or the official docs, and the OSV status of the new version.
3. **Special watch items** from the policy: TypeScript 7 vs typescript-eslint support, Electron majors (the pinned line must stay within the three supported majors), Drizzle 1.0, Playwright's Electron status, overrides that can be removed.
4. **Deprecated packages:** list any `deprecated` warnings from the install and whether they are direct or transitive.
5. **Output**, concise: a table of proposed updates (package, current, proposed, reason, risk, tests to run) and a separate list of findings with no fix available. End by asking the user which updates to approve. After approval, updates go in a separate pull request with the upgrade checklist from the policy.
