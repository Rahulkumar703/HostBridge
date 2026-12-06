# ADR-0018: Optional AssemblyAI cloud subtitles with several API keys

Status: Accepted and built 2026-12-06 (you approved by asking for the Pro model and test key; live check done with a test key, Hindi untested)
Date: 2026-12-06
Relates to: ADR-0016 (local subtitles; it says nothing leaves the PC, which stays true while the cloud engine is off)

## Context
Local subtitles work but cost CPU and a model download. The user wants an optional cloud engine (AssemblyAI streaming v3) and to enter several free-tier keys, because the free tier is a one-time $50 credit per account, not a renewing quota. Research and sources: `docs/planning/M7_CLOUD_SUBTITLES_PLAN.md`.

## Decision (proposed)
- Setting `subtitleEngine` = `local` (default) or `cloud`. Cloud is opt-in with a confirmation that call audio goes to AssemblyAI; no connection is made before that. UI and the subtitle indicator label the cloud engine in text.
- Keys are stored encrypted with Electron `safeStorage` (async API) in main; the renderer sees only label, last 4 characters, state and usage. Nothing is saved if encryption is unavailable.
- Main mints 60 s temporary tokens with `fetch`; the utility process that already owns the PCM port opens `wss://streaming.assemblyai.com/v3/ws` with the token. Raw keys never reach the worker or renderer. No new dependency. CSP `connect-src` unchanged (no renderer network).
- Sessions open on first speech and are terminated after 20 s of silence, because billing is by open session time.
- Rotation in a pure `key-pool`: first usable key in the user's order; `Insufficient funds`, invalid or disabled key mark it unusable; "too many new sessions" is a 60 s cooldown, not exhaustion; when none is usable, fall back to the local engine and tell the user.
- Usage shown per key is counted locally (billed session seconds from `Termination`, per month) and labelled local/estimated. No remaining-credit figure, because AssemblyAI documents no endpoint for it.

## Changes made while building (2026-12-06)
- The engine choice and keys run inside the existing subtitle worker: the worker holds the cloud engine and, when local model files are installed, creates the local engine only on fallback, so the audio port is not re-created.
- Live finding: the service sends `Turn` messages without a `type` field; the engine accepts a message with `end_of_turn`. `language_codes` ['hi','en'] or ['en','hi'] made English audio come out in Devanagari; no language is forced (the model code-switches by itself). Hindi quality is untested.
- Model: `universal-3-6-pro` (you chose Pro), list price $0.45/h.
- Parakeet 0.6B removed the same day (you asked): 110M is the only local model.
- Token endpoint confirmed live: `POST https://token.assemblyai.com/v1/token` returns 200 with a `token`.

## Alternatives considered
- Official SDK (`assemblyai` npm): more code and a dependency for something fetch + WebSocket do; rejected unless you prefer it.
- Network in the renderer: needs a CSP origin and puts tokens in the page; rejected.
- Streaming audio through main: extra copying; rejected.
- One key only: does not meet the request.

## Consequences
- Privacy statement changes while cloud is on: voices of all call participants are sent to a US third party; the participant notice must say so.
- Costs money once free credit ends; exhaustion is only discovered when AssemblyAI refuses a session.
- Free accounts allow 5 new sessions per minute, so many speakers joining at once may briefly wait.
- Terms of service for using many free accounts to avoid paying are the user's responsibility; the app only rotates keys the user enters.
