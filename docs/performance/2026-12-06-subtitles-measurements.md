# Subtitles measurements (ADR-0016), 2026-12-06

**Hardware:** Intel Core i7-10750H, 12 logical cores, 15.9 GB RAM, Windows 11 (10.0.26300). Free RAM at start 2.4 to 3.2 GB (machine was busy). Docker services (api, postgres, livekit) were running during the test (not stopped, they are not this agent's); this does not change per-process app numbers but the machine was under memory pressure.
**Build:** dev build (`electron .` from `apps/desktop`), not the packaged installer. Numbers for the packaged build may differ.

## Method
Opt-in spec `apps/desktop/e2e-call/measure-subtitles.spec.ts` (`HOSTBRIDGE_MEASURE_SUBTITLES=1`, model folder and wav passed by env vars). Two app instances in one room, cameras off (1:1 audio). Peer B publishes a 6.6 s speech wav (16 kHz mono, looped) as its microphone via `--use-file-for-fake-audio-capture`. Instance A is measured with `app.getAppMetrics()`, private bytes and CPU summed over all app processes including the subtitles utility process; 6 s warm-up, then 30 s (off) or 40 s (on) sampled every 2 s. Subtitles on = header toggle plus "People's voices" switch. Model files came from the real download (below). Two full runs; both agree.

## Results (run 1 / run 2; budget is private memory)
| | Private MB avg (max) | Working set MB avg | CPU, % of one core avg (max) |
|---|---|---|---|
| Subtitles OFF | 354.4 (372) / 354.6 (376) | 742 / 742 | 1.6 (1.8) / 1.6 (1.9) |
| Subtitles ON | 532.1 (539) / 526.6 (533) | 1023 / 1019 | 2.8 (3.0) / 2.9 (3.7) |
| Difference | +178 / +172 | +281 / +277 | +1.2 / +1.3 |

Per process, ON: Utility (subtitles) 161 to 164 MB, GPU +14 to +16 MB, renderer Tab +5 to +7 MB. Utility process CPU about 0.7 to 0.9% of one core.

## Against budgets
- **Subtitles-on proposed +150 MB: NOT MET.** +172 to +178 MB private (+22 to +28 MB over). CPU is far under (one core at 25%): 1.3 to 3.7% of one core.
- **1:1 audio 300 MB: NOT MET, with or without subtitles.** The OFF baseline here is 354 MB, versus 292 MB in the M1 measurement. This run uses two instances with the test instruments and fake devices on a busy machine, so it is not directly comparable; the cause was not investigated. Subtitles ON total 527 to 532 MB is 75% over the 300 MB budget. CPU 1:1 audio 5%: met (2.8 to 3.7% of one core, 0.2 to 0.3% of all cores).

## Real model download
Run with the app's `createModelManager` and real network (Node `fetch` instead of Electron `net.fetch`, otherwise the same code) into a scratchpad folder, not the repo. 4 files, 72,654,782 bytes (69.3 MB), 17.2 s; progress 0 to 100; `isReady()` true after; no `.part` files left; SHA-256 checks passed. A second download of the same files after truncating the encoder to 1,000,000 bytes: the manager detected it as not ready, downloaded again (14.9 s) and was ready. Unit tests added for a truncated body and a truncated file on disk (`model-manager.test.ts`, 11 passed).

## Recognition and copy
- First text appeared 4.4 s and 5.9 s after turning subtitles on (includes starting the utility process, loading the model and waiting for audio; not a per-word delay measurement). Text is correct English from the wav: "...the squalid quarter of the brothels after early nightfall the yellow lamps would light...".
- The looped wav has no pause, so the engine does not reach an endpoint and lines grow very long (about 300 characters) and repeat. This is an artefact of the test input, not measured on natural speech with pauses.
- **BUG, copy icon fails for lines over 64 characters.** The spec's copy step failed in both runs: the clipboard stayed unchanged. Direct probe via `window.hostbridge.copyText`: 64 characters accepted, 65 rejected. Cause: `copyTextSchema = z.string().min(1).max(64)` in `packages/shared/src/ipc.ts` line 181 (sized for room codes) is reused for subtitle lines; the "Copy all subtitles" button will fail the same way. Production fix needed (a separate larger schema for the copy channel); not changed by QA.

## Not measured
Packaged build; shared-screen-sound source; 3 simultaneous streams; group calls; CPU with natural speech and silences; accuracy (word error rate) on compressed call audio; subtitles delay from speech to text; 2-hour soak with subtitles on; stop of the utility process after 2 minutes hidden.

## Parakeet second-pass spike (2026-12-06, plain node, 1 thread, i7-10750H, 3 short clean clips, not a real call)

Measured by a previous agent (scripts in the session scratchpad, not in the repo).

| Model | Download | Load | RSS | Peak private | Speed | Errors / words | Casing and punctuation | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Streaming zipformer (baseline) | n/a | 2.7 s | 167 MB | 160 MB | n/a | 0 / 56 | no | current model |
| Parakeet TDT 0.6B v2 int8 | 482 MB | 2.6 s | 718 MB | 1238 MB | 6.6 s clip 1.13 s wall (0.80 s with 2 threads); 16.7 s clip 2.9 s (1.9 s, CPU 4.0 s) | 2 / 56 | yes | No: about +950 MB, delay 2 to 3 s on long utterances |
| Parakeet TDT transducer 110M int8 | 108 MB | 1.3 s | 216 MB | 464 MB (about +250 MB over baseline) | 6.6 s clip 0.29 s; 16.7 s clip 0.79 s | 1 / 56 | yes, on most | Plausible as optional second pass for punctuation and casing; no measured accuracy gain on this tiny set |
| Parakeet tdt_ctc 110M | 104 MB | about the same | about the same | about the same | about the same speed | not recorded | not recorded | Skip: worse in noise |

Caveats: the tiny clean test set cannot show accuracy differences; plain node is not an Electron utility process; memory includes about 36 MB node baseline.
