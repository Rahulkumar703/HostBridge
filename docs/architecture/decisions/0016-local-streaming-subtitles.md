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
- Separate budget while subtitles are on (proposed +150 MB private memory, one core at 25% or less), measured in M6.

## Alternatives
Whisper with VAD (not streaming, 1 to 3 s delay); server-side speech-to-text (breaks PRIV-01); bundling the model (+70 MB installer, kept as fallback); WASM in the renderer (more renderer memory, worse CPU).

## Consequences
New native dependency and a download source; security review of IPC and the download; accuracy on compressed call audio must be measured; the utility process cannot use Chromium's sandbox. Unpacked `.node` and DLL files sit outside asar integrity checks (per-user install, so low risk). The utility process gets a minimal environment (SystemRoot, windir, PATH, TEMP, TMP only). Unverified until the spike: pnpm layout vs the addon's sibling package, and running in a utility process on Windows.

## Sources (2026-12-06)
- https://github.com/k2-fsa/sherpa-onnx/blob/master/nodejs-addon-examples/README.md
- https://github.com/k2-fsa/sherpa-onnx/blob/master/scripts/node-addon-api/lib/addon.js
- https://github.com/electron/electron/blob/main/docs/api/utility-process.md
