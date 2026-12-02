---
name: performance-audit
description: Measure HostBridge CPU, memory, bundle size and network use against the resource budgets and report real numbers. Use before milestone M4 sign-off, before releases, and after changes that risk the budgets.
disable-model-invocation: true
context: fork
agent: qa-performance-engineer
argument-hint: '<scenario, e.g. idle hidden, 1:1 audio, 1:1 video, group of 8>'
---

Performance audit: $ARGUMENTS

1. Budgets: `.claude/rules/performance.md` (source: `requirement.md` section 5). Scenarios and methods: `docs/architecture/REALTIME_ARCHITECTURE.md` sections 9 and 10.
2. **Preparation:** run `pnpm services:stop` unless the scenario needs the services; close other heavy apps; note hardware and Windows version; build first (`pnpm build`) and measure the production build or packaged app, not the dev server.
3. **Measure**, do not estimate: `app.getAppMetrics()` (through a small test or the Playwright Electron API), Task Manager values for all app processes, `chrome://webrtc-internals` for media, bundle sizes from the build output. For soak tests, sample memory over time.
4. **Output**, concise: a table of scenario, measured memory and CPU (average and peak), budget, pass/fail; bundle size change; methodology (tool, duration, hardware); deviations. Save the table to `docs/performance/<date>-<scenario>.md`.
5. Scenarios you could not measure here (for example real multi-user calls) are listed as "not measured", never guessed.
