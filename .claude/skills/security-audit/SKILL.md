---
name: security-audit
description: Independent security review of a change or an area of HostBridge against the security architecture and checklist. Run before merging security-relevant work and before releases.
disable-model-invocation: true
context: fork
agent: security-auditor
argument-hint: '<diff, files or area to review>'
---

Security review of: $ARGUMENTS

If no target is given, review the uncommitted changes and the last commit (`git diff HEAD` and `git show HEAD`).

1. Read `docs/architecture/SECURITY_ARCHITECTURE.md` (threat model T1 to T15, checklist in section 9) and the rules in `.claude/rules/electron-security.md` and `backend.md` that apply.
2. Inspect only the relevant code. Check: isolation and window settings, IPC sender and schema validation, permission and navigation rules, CSP, app link parsing, token and secret handling, API validation, auth and owner checks, rate limits, logging, dependency changes (`pnpm audit`).
3. Verify each finding in the code or configuration. Mark anything you could not verify as "unverified". Never read `.env` files or print secrets.
4. Output, concise:
   - **Verdict:** pass / pass with fixes / fail.
   - **Findings**, most severe first: severity, `file:line`, issue, concrete fix.
   - **Checklist items now evidenced** (item, evidence) and items still open.
   - **Not reviewed.**
