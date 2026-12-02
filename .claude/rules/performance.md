---
paths:
  - 'apps/desktop/**'
---

# Performance rules

Budgets (`requirement.md` section 5, NFR-01 to NFR-07): idle hidden at most 200 MB and under 1% CPU; 1:1 audio 300 MB and 5%; 1:1 video 500 MB and 15%; group of 8 with one share viewed 700 MB and 25%; 2-hour soak with at most 10% memory growth.

- **"Memory" in the budgets means private memory** summed over all app processes (decision D-15). Also record the working set, but judge budgets by private memory. The M1 audio call is at 292 of 300 MB: watch it.
- **Measure, do not assume.** Use `app.getAppMetrics()`, `chrome://webrtc-internals` and Task Manager; record results with the hardware and date in `docs/performance/`.
- **Stop the Docker services** (`pnpm services:stop`) when measuring the app, so Docker's memory does not distort numbers.
- Keep bundles small: renderer is minified (about 220 kB JS today); watch size changes in the build output when adding dependencies.
- One window only. Lazy-load features not needed at start (later: speech-to-text, in-app browser). No polling loops or timers that wake an idle app.
- Hidden window: no video attach or decode, no animation, audio continues.
- Prefer fewer, smaller dependencies. A new dependency that adds noticeable size or startup cost needs a reason.
- A change that risks a budget gets a before and after measurement in the pull request or report.
