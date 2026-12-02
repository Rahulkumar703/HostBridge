# M1 first resource measurements (2026-12-02)

_First numbers for the call path, from the opt-in test `apps/desktop/e2e-call/measure.spec.ts`. They are **rough**; read the caveats before comparing them with the budgets._

## Method

- **Hardware and OS:** Intel Core i7-10750H @ 2.60 GHz, 12 logical cores, 15.9 GB RAM, Windows 11 (10.0.26300).
- **What ran:** two copies of the app (dev build `out/`, not packaged) on this PC; local LiveKit and Postgres in Docker; the API dev server. The measured app is instance "A" only, **all its processes** (main, renderer, GPU, utilities), read with `app.getAppMetrics()`.
- **Sampling:** a 6 s warm-up, then a sample every 2 s for 20 s (idle) or 30 s (calls). Memory is the sum over A's processes; CPU is the sum of per-process `percentCPUUsage` (percent of **one core**), also shown divided by 12 as percent of the whole CPU.
- **Media:** Chromium's **synthetic camera and microphone** (`--use-fake-device-for-media-stream`), 720p simulcast, Opus with DTX and RED. In the video scenario A sends its camera and decodes one remote video. Nothing else heavy was closed on purpose; other programs were running.
- **Not measured:** the hidden-window idle budget (hide arrives in M3), a real camera, the packaged app, three or more participants, screen share, a 2-hour soak.

## Results (app A, all processes)

| Scenario | Memory, working set avg (max) | Memory, private avg (max) | CPU, % of one core avg (max) | CPU, % of all cores avg |
|---|---|---|---|---|
| App open, join screen, window **visible** | 332 MB (340) | 130 MB (138) | 0.02 (0.06) | 0.001 |
| 1:1 **audio** call (cameras off) | 693 MB (695) | 292 MB (294) | 0.60 (0.63) | 0.05 |
| 1:1 **video** call (cameras on, 720p) | 672 MB (674) | 250 MB (252) | 2.31 (2.39) | 0.19 |

Process split in the video call (working set): Browser 112 MB, GPU 154 MB, main-process utilities 53 + 89 + 112 MB, renderer (Tab) 153 MB.

## Against the budgets (`requirement.md` §5.1)

**Update 2026-12-02: you decided the budgets mean private memory (D-15).** By that measure all three scenarios are within budget; the 1:1 audio call is close (292 of 300 MB). The table below shows both memory figures as measured; read the "Private memory" column as the verdict.

| Budget | Limit | Private memory | Working-set memory | CPU | Verdict |
|---|---|---|---|---|---|
| Idle, window hidden | 200 MB, < 1% | not measured | not measured | not measured | **Open until M3** (visible idle: 130 MB private, 332 MB working set) |
| 1:1 audio call | 300 MB, < 5% | 292 MB: within, **only 3% headroom** | 693 MB: over | 0.05% of all cores: within | **Depends on the memory metric** |
| 1:1 video call (720p) | 500 MB, < 15% | 250 MB: within | 672 MB: over | 0.19% of all cores: within | **Depends on the memory metric** |

## What these numbers do and do not tell us

1. **The memory metric is ambiguous in the requirement.** "Memory (all app processes)" could mean private memory (what Task Manager shows by default) or the working set (includes shared pages such as Electron's own libraries, so it overstates). By private memory the budgets hold; by working set the call budgets are missed. **Decision needed (new question Q-23)**; I recommend private memory, the figure users see in Task Manager, with the working set recorded alongside.
2. **The audio call uses more memory than the video call.** That is odd and unexplained; likely the order of measurement (the audio scenario came right after the first connection, with the connection's start-up allocations still settling) rather than a real effect. Repeat in a different order before drawing conclusions.
3. **The CPU figures look very low** (2.3% of one core for a 720p simulcast send plus one decode). Possible reasons: hardware video encode and decode on the GPU, a cheap synthetic camera, a lightly loaded call. **The CPU reading has not been cross-checked** against Task Manager or performance counters; do that in M4 before relying on it. GPU load is not part of a CPU percentage.
4. The measured build is the **development build**, with the unminified main and preload bundles; the packaged app may differ.
5. Renderer JavaScript is now **839 kB** (CSS 10 kB) after adding the LiveKit client (it was 220 kB). Code splitting is a possible M4 task if start-up or idle memory suffers.

## Next measurements (M4 or earlier if asked)

Real camera and microphone on this PC; packaged app; hidden-window idle (after M3); 3, 5 and 8 participants; one and two shares viewed; the 2-hour soak; Task Manager cross-check; repeated runs in alternating order for variance.
