---
name: test-feature
description: Write and run tests for a HostBridge feature or change at the right layers, and report real results. Use after implementing, or to add coverage for a requirement or acceptance criterion.
disable-model-invocation: true
context: fork
agent: qa-performance-engineer
argument-hint: '<feature, files or acceptance criterion ID>'
---

Test: $ARGUMENTS

1. Read the relevant acceptance criteria (`docs/product/ACCEPTANCE_CRITERIA.md`) and the code under test. Follow `.claude/rules/testing.md`.
2. Pick the lowest layer that proves the behavior: unit, component (jsdom), IPC and Electron smoke/E2E, or realtime/performance. Security boundaries and failure paths first.
3. Write tests only (test files and test config); never change production code. If you find a bug, report it with a failing test that demonstrates it.
4. Run the cheapest relevant command first (`pnpm --filter <package> test`, then `pnpm test`, then `pnpm test:e2e` only if needed).
5. Output, concise: tests added (file, behavior), commands run with their actual pass/fail counts, bugs found, acceptance criteria now covered, gaps. Never claim coverage you did not measure.
