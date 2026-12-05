# M4 measurements (2026-12-05)

Measured with `apps/desktop/e2e-call/measure-m4.spec.ts` (opt-in). Command: `HOSTBRIDGE_MEASURE=1 HOSTBRIDGE_MEASURE_PEERS=8 pnpm exec playwright test -c apps/desktop/playwright.call.config.ts measure-m4` -> 2 passed (3.5m). Source: `app.getAppMetrics()` of the **viewer** instance (all its processes summed), 15 samples over 30 s per scenario after a 6 s warm-up. Budget metric is private memory (D-15); working set shown for reference.

## Setup

- Intel Core i7-10750H, 12 logical cores, 15.9 GB RAM, Windows 10.0.26300.
- 8 app instances on this one PC (1 viewer + 7 peers, synthetic cameras on in all), 3 of the peers sharing a synthetic screen. LiveKit, Postgres and the API ran in Docker (not stopped, contrary to `.claude/rules/performance.md`). Free RAM fell from 4.0 GB to 1.7 GB with 8 instances, so the PC is near its limit.

## Results (viewer instance)

| Scenario | Private MB avg / max | Working set MB avg / max | CPU % of one core avg / max | % of all 12 cores avg / max | Budget (5.1) |
|---|---|---|---|---|---|
| Idle, window hidden, no call | 179.8 / 197.5 | 359.3 / 375.7 | 0.04 / 0.20 | 0.004 / 0.017 | 200 MB, <1%: **met, 2.5 MB headroom at max** |
| 8 in room, cameras on, 1 share viewed | 371.6 / 376.8 | 798.5 / 801.6 | 6.68 / 7.85 | 0.56 / 0.65 | 700 MB, <25%: met |
| 8 in room, 3 shares published, 2 viewed | 403.0 / 421.5 | 843.4 / 865.9 | 7.14 / 7.66 | 0.60 / 0.64 | 700 MB, <25%: met |
| Same, viewer window hidden | 406.5 / 423.2 | 856.9 / 888.6 | 6.74 / 7.64 | 0.56 / 0.64 | n/a |

All 8 instances at one moment (private MB each): 401, 457, 445, 453, 347, 354, 349, 365; total 3171 MB.

## Findings and deviations

- **Hidden window does not reduce work.** With the viewer window hidden in the call, private memory and CPU are the same as visible (about 6.7% vs 7.1% of one core). `requirement.md` 5.3 and the realtime rule say video attach and decode stop while hidden. Either the hide used here (`BrowserWindow.hide()`, as the smoke test does) does not reach the renderer as hidden, or decode is not paused. Not diagnosed; needs a product check.
- Idle hidden is 197.5 MB max against 200 MB: within budget but almost no margin.
- Budgets are for mid-range laptops; CPU is a share of one core and of all 12 cores (both shown, as the budget does not say which).
- Limits: one run per scenario; synthetic camera and screen; 8 instances share one CPU so contention distorts numbers; the 8-person budget is measured here for the first time with 8 real app instances; Docker was running; the viewer sees 7 video tiles but adaptive stream may lower layers for small tiles. Idle CPU of the hidden window was measured with no call only.
