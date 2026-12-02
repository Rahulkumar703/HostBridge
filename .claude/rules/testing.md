---
paths:
  - '**/*.test.ts'
  - '**/*.test.tsx'
  - 'apps/desktop/e2e/**'
  - '**/vitest.config.*'
  - 'apps/desktop/playwright.config.ts'
---

# Testing rules

Acceptance criteria: `docs/product/ACCEPTANCE_CRITERIA.md`.

- **Never claim a test passed, or coverage or a budget was met, without running it and quoting the result.**
- **Run the cheapest check first:** one test file, then the package, then the workspace, then E2E. Commands: `pnpm test`, `pnpm test:e2e`, or `pnpm --filter <package> test`.
- **Layers:** unit tests beside the code (`*.test.ts`); component tests with Testing Library (jsdom docblock); Electron smoke and E2E tests in `apps/desktop/e2e` (Playwright's Electron support is experimental, so keep them few and robust); realtime and performance tests per `REALTIME_ARCHITECTURE.md` section 10.
- **Test the security boundaries first:** IPC sender and schema checks, permission rules, navigation, path traversal, CSP, app link parsing with hostile input.
- **No real network, no real secrets in unit tests.** Use fakes. Integration tests that need Postgres and LiveKit use the Docker services and run on Linux CI.
- Each test states one behavior; no tests that only mirror the implementation; avoid sleeps (wait for conditions).
- **Do not change production code to make a test pass, and do not delete or weaken a failing test.** Report the bug.
- A fix for a bug comes with a test that failed before the fix.
