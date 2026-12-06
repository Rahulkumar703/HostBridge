# ADR-0016: Local streaming subtitles in a utility process

_Status: accepted by the user's go-ahead on 2026-12-06 (plan: `docs/planning/M6_SUBTITLES_PLAN.md`). Review by `architect` agent, 2026-12-06._

## Context (original requirement FR-20 / F9, PRIV-01, PRIV-02, NFR-04)
Subtitles must come from a local engine with a delay under 1 second. No audio or text may leave the device or be stored. The engine must load lazily. The 1:1 audio call already uses 292 of the 300 MB private-memory budget (D-15).

## Decision
- Engine: sherpa-onnx `OnlineRecognizer` (English streaming int8 model) through `sherpa-onnx-node`, exact version pinned, `numThreads: 1`, endpointing on.
- It runs in an Electron `utilityProcess` started only while subtitles are on (stopped after about 2 minutes hidden or off).
- Audio path: renderer AudioWorklet (16 kHz mono, 100 ms chunks) to the preload, which holds one end of a `MessageChannelMain` port; main gives the other end to the utility process. React only sees two typed calls (`pushPcm`, `onText`); the port never reaches React.
- Sources: shared-screen sound (on by default) and other people's voices. At most 3 streams, chosen from LiveKit active speakers, shared-screen sound first; streams switch only at an endpoint.
- Model: downloaded by the main process on first use, file by file, from a URL pinned to a fixed revision, each file checked against a SHA-256 written in the code, written to a temp file and renamed after the check. No archive unpacking.
- Packaging: native files excluded from asar (`asarUnpack`), `sherpa-onnx-node` external in electron-vite. A packaged spike on Windows x64 proves it before the feature is built on it.
- Text and speaker names are plain text only. Copy uses the existing `clipboard:copyText` channel. A visible "Subtitles on" indicator shows while active.
- Separate budget while subtitles are on: **+180 MB private memory** (decided by the user, 2026-12-06, after the measured +172 to +178 MB; the first proposal was +150 MB) and one core at 25% or less (measured 2.9%). The normal budgets apply with subtitles off. The memory baseline above 300 MB for the 1:1 audio call (355 MB in a dev build) is a separate open item to re-measure on a packaged build.

- Parakeet 110M choice (decision, 2026-12-06): the int8 package exists officially only as a GitHub release .tar.bz2 (we do not unpack archives), and the csukuangfj Hugging Face repos of that name are empty. The int8 files are taken individually from the third-party repo `punitd/sherpa-onnx-nemo-parakeet_tdt_transducer_110m-en-36000-int8` at commit `66a4fa70643dc7ce25c9b38b2f87e1b35ddad33d` (137 MB total; SHA-256 pinned in code; tokens.txt identical to the official one). Smoke test: same text and punctuation as the official archive on two test clips; about +470 MB private memory with one thread. The float32 option (477 MB download, about +785 MB) was rejected. Risk: a third party hosts the files; the pinned hashes protect against change, not against the original upload being wrong.

## Alternatives
Whisper with VAD (not streaming, 1 to 3 s delay); server-side speech-to-text (breaks PRIV-01); bundling the model (+70 MB installer, kept as fallback); WASM in the renderer (more renderer memory, worse CPU).

## Consequences
New native dependency and a download source; security review of IPC and the download; accuracy on compressed call audio must be measured; the utility process cannot use Chromium's sandbox. Unpacked `.node` and DLL files sit outside asar integrity checks (per-user install, so low risk). The utility process gets a minimal environment (SystemRoot, windir, PATH, TEMP, TMP only). Unverified until the spike: pnpm layout vs the addon's sibling package, and running in a utility process on Windows.

## Sources (2026-12-06)
- https://github.com/k2-fsa/sherpa-onnx/blob/master/nodejs-addon-examples/README.md
- https://github.com/k2-fsa/sherpa-onnx/blob/master/scripts/node-addon-api/lib/addon.js
- https://github.com/electron/electron/blob/main/docs/api/utility-process.md

## Amendment 2026-12-06: voice activity detection plus one offline model (supersedes the streaming design)

**Decision (user decisions, spike `bench2.cjs`).** The streaming zipformer model is removed (catalog, download, Settings list, code). One pipeline serves both remaining models, Parakeet 110M (default) and Parakeet 0.6B: per audio source a Silero VAD (`Vad`, sherpa-onnx-node 2.0.3, 512-sample windows at 16 kHz, minimum silence 0.4 s, phrase force-split at 12 s) cuts speech into phrases; each phrase plus 0.4 s of trailing silence is decoded by the offline NeMo transducer and shown as one final line. Text appears per phrase (no growing partial words). A stored selection of `zipformer-en` becomes `parakeet-110m`; the old model folder (`models/subtitles-en`) is removed once through the app's own `ModelManager.remove`.

**Measured in the spike** (one source, real-time feed): 110M, 0.35 to 0.46 s from end of speech to text, about 11% of one core, 262 MB; 0.6B, 0.45 to 0.75 s, 19%, 810 MB. Delay up to about 1 s is accepted. Main audience: Indian English; interviews (Java, Spring Boot, React, Angular).

**VAD file (pinned).** `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx`, 643,854 bytes, SHA-256 `9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6`. Downloaded with the same temp-then-rename hash check as the model files; a copy lives in each model folder.

**Hotwords.** Offline config `modelType nemo_transducer`, `modelingUnit bpe`, `bpeVocab` (generated from `tokens.txt` as `token<TAB>-1.0`, in the model folder, not downloaded), `modified_beam_search`, `hotwordsScore 3`; each phrase gets `createStream('A/B/C')`. Terms come from built-in terms plus the user's list (`subtitleUserTerms`, at most 200 of 60 characters, Settings file); changes apply from the next phrase without restart. The text corrector runs after text normalization. Spike: fixed "Kubernetes" and "PostgreSQL" on both models.

**Fast speech.** Rate limit allows a 4 s burst (then 3x real time); decode queue holds at most 3 phrases behind the running one (the oldest is dropped); drops, stream-cap refusals and decode errors are counted and logged (first, then every 20th).

**Consequences.** The `replaces` field stays in the shared schema but is no longer sent. Hotword decoding uses beam search; the spike CPU numbers were measured with greedy search, so CPU with hotwords is not yet measured. The third-party 110M files note above still applies.

## Amendment (2026-12-06): external buffers

`Vad.front()` in sherpa-onnx-node 2.0.3 defaults to `enableExternalBuffer = true`, which returns an external ArrayBuffer that Electron's V8 memory cage rejects ("External buffers are not allowed") in the utility process. The engine now calls `vad.front(false)` (copied buffer). Verified with the smoke driver on real speech.
