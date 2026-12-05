# M6 plan: live subtitles (FR-20, requirement F9)

_Status: PROPOSED, waiting for your approval. Written 2026-12-06. Nothing is built._

## What you asked for (decisions, 2026-12-06)

- A **subtitle icon** in the call header toggles subtitles on and off.
- Under it, two switches: **Shared screen sound** (on by default) and **People's voices** (other people's microphones).
- Engine: **streaming sherpa-onnx**, delay under 1 second. Language: **English only** at first.
- Each subtitle line has a **copy icon**.

## How it works (recommendation)

```mermaid
flowchart LR
  A[LiveKit remote audio tracks] --> B[Renderer: AudioWorklet, 16 kHz mono chunks]
  B -->|MessagePort, no Node in renderer| C[Utility process: sherpa-onnx OnlineRecognizer]
  C -->|partial and final text| D[Renderer: subtitle bar]
  D --> E[Copy icon to clipboard]
```

- Everything runs **on the viewer's PC**. No audio or text leaves the device, nothing is stored (PRIV-01, PRIV-02 stay true). No API change.
- One recognizer stream per source (each speaker, each shared screen sound). Cap at **3 active streams**; the loudest wins, others are skipped (keeps CPU and memory inside the budget).
- The engine lives in an Electron **utility process**, started only when subtitles are switched on and stopped (memory freed) when switched off or the window stays hidden. Endpointing is on, so silence costs almost nothing.
- Partial words update the current line live; at an endpoint the line is finalised and gets a speaker label (name from LiveKit, never from a payload). Only the last few lines are kept in memory; cleared on leave.
- **Copy icon**: copies the line (or all visible lines) as plain text via the clipboard API exposed through the typed preload bridge.

## Open risks (honest)

- **Memory:** the 1:1 audio call is at 292 MB of the 300 MB private-memory budget (D-15). A streaming model plus runtime will exceed that while subtitles are on. Proposal: the budget applies with subtitles **off**; with subtitles on we measure and record the extra cost. Needs your OK.
- **Accuracy:** streaming models are less accurate than Whisper, and call audio is compressed. Hotword lists and a better int8 model can help; measured with a small test set in the build.
- **Model file:** about 70 MB, **downloaded on first use** from a pinned URL with a checksum check (not bundled, so the installer stays small). Needs your OK (new download source).
- **New dependency:** `sherpa-onnx-node` (native addon for Windows x64). Exact version and OSV/audit check to be confirmed with current docs before install. Needs your OK per the project rules.
- Shared screen sound only exists when the sharer shares computer sound (already supported).

## Steps (after approval)

1. ADR (utility process, model download, memory budget with subtitles on) and update FR-20 in the feature matrix.
2. Dependency and model: add `sherpa-onnx-node`, model download with checksum, tests.
3. Utility process and typed IPC (main), audio capture to PCM in an AudioWorklet (renderer), recognizer wrapper.
4. UI: header subtitle icon, popover with two switches, subtitle bar with copy icon; checked at 640x420.
5. Tests: unit (chunking, stream cap, text assembly), real-app E2E with a recorded speech sample, then measure CPU and memory with subtitles on.
6. Security review (IPC, download, utility process) and status update.

## Agents

`architect` (ADR), `realtime-engineer` (audio capture and tracks), `electron-engineer` (utility process, IPC, download), `frontend-engineer` (UI), `qa-performance-engineer` (tests, measurements), `security-auditor` (review).
