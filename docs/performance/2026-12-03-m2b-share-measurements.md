# M2b screen share measurements (2026-12-03)

Measured, not estimated. Source: `app.getAppMetrics()` of the **viewer** app instance (all its processes summed), 15 samples over 30 s per scenario after a 6 s warm-up. Test: `apps/desktop/e2e-call/measure.spec.ts`, test "viewer resource use with 1, 2 and 3 simultaneous shares".
Command: `HOSTBRIDGE_MEASURE=1 pnpm exec playwright test -c apps/desktop/playwright.call.config.ts measure -g "simultaneous"` -> 1 passed (3.1m).

## Hardware and setup

- Intel Core i7-10750H @ 2.60 GHz, 12 logical cores, 15.9 GB RAM, Windows 10.0.26300, date 2026-12-03.
- Four app instances on this one machine (1 viewer + 3 sharers), synthetic cameras on in all four, synthetic screen capture, LiveKit in Docker (**Docker services were running**, contrary to `.claude/rules/performance.md`; this affects machine load, not the viewer's own process numbers).
- The sharers run on the same CPU as the viewer, so contention may inflate or distort CPU slightly.

## Results (viewer instance)

Budget basis per D-15: private memory. Working set shown for reference.

| Scenario | Private MB avg / max | Working set MB avg / max | CPU % of one core avg / max | CPU % of all 12 cores avg / max |
|---|---|---|---|---|
| 4 in room, 1 share published and viewed | 338.1 / 345.5 | 741.1 / 750.1 | 7.77 / 8.95 | 0.65 / 0.75 |
| 2 shares published, 2 viewed | 365.9 / 378.2 | 783.6 / 799.6 | 8.85 / 9.50 | 0.74 / 0.79 |
| 3 shares published, 2 viewed (third is an offer only) | 371.6 / 400.6 | 797.1 / 917.8 | 9.18 / 9.98 | 0.76 / 0.83 |
| 3 shares published, 0 viewed | 344.9 / 370.1 | 745.4 / 767.3 | 7.61 / 9.50 | 0.63 / 0.79 |

Process breakdown (working set, last sample, 2 viewed): Browser 109, GPU 204-212, Tab 212, Utility 51/91/115 MB.

Note: "3 shares viewed at once" cannot be measured: the app caps watching at 2 (`MAX_WATCHED_SHARES`, requirement design). The 3-published scenario is the worst case.

## Against requirement.md section 5 (group of 8, one share viewed: 700 MB, 25%)

- Private memory: max 400.6 MB (worst case) vs 700 MB: within budget.
- CPU: max 9.98% of one core (0.83% of all cores) vs 25%: within budget under either reading.
- Working set (not the budget metric) reaches 917.8 MB max; it would exceed 700 MB if judged that way, which D-15 says not to do. Recorded, not hidden.

## Deviations and limits

- The room had 4 participants, not 8; per-participant video decode of 3 more cameras is not covered. The result is a lower bound for the 8-person budget.
- Synthetic capture of a real screen at the app's 5-15 fps cap; real content may cost more.
- Single run per scenario; no repeat variance measured.
- Docker was running (see above).
