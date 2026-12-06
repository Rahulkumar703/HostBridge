# Plan: optional AssemblyAI cloud subtitles (several API keys)

Status: **built 2026-12-06** (see ADR-0018 for what changed while building, and `docs/PROJECT_STATUS.md` for what was verified). Model is Universal-3.6 Pro; no language is forced. Decision record: ADR-0018.
Date: 2026-12-06. Marking: [req] original requirement, [rec] recommendation, [dec] decision (none final until approved).

## What the user asked [req from the user, this session]
An optional AssemblyAI cloud engine. The user enters many free-tier API keys; the app switches by itself when one is used up; usage per key is shown if possible. Local engine (ADR-0016) stays the default and the fallback.

## Research (official docs via Context7 `/websites/assemblyai`, checked 2026-12-06)
| Topic | Finding | Source |
| - | - | - |
| Endpoint | `wss://streaming.assemblyai.com/v3/ws?sample_rate=16000&speech_model=<model>&token=<temp token>` (v3 only; v2 returns HTTP 410) | https://www.assemblyai.com/docs/coding-agent-prompts |
| Models / price | Universal-3.6 Pro Realtime and 3.5 Pro: $0.45/h; Universal-Streaming English or Multilingual: $0.15/h (billed per hour of **open session**, not of audio) | https://www.assemblyai.com/docs/getting-started/models |
| Audio | Raw PCM 16-bit mono, chunks of 50 to 1000 ms, not faster than real time (else close 3007). Matches our 16 kHz port. | https://www.assemblyai.com/docs/streaming/common-session-errors-and-closures |
| Auth | API key in an `Authorization` header, or a short-lived **temporary token** (`POST https://token.assemblyai.com/v1/token`, body `{product:'streaming', expires_in_seconds}`, key in `authorization`) passed as `token=` in the URL. A browser WebSocket cannot send headers, so tokens are the route. | coding-agent-prompts page |
| Messages | `Begin`, `Turn` (`transcript`, `end_of_turn`), `Termination` (`audio_duration_seconds`, `session_duration_seconds` = billed), client sends `Terminate`. | https://www.assemblyai.com/docs/streaming/message-sequence |
| Free tier | New accounts get **$50 credit** (no expiry) for streaming too. It is a balance, not a monthly quota. At $0 access is paused. Free account: **5 new sessions per minute**. | https://www.assemblyai.com/docs/billing-and-pricing , .../streaming/rate-limits |
| Exhausted / error signals | All close code **1008** after an `Error` message whose text tells them apart: `Insufficient funds` (key exhausted), `Invalid API key`, `API key is disabled`, `No metronome account found` (all: mark key unusable), `Too many concurrent sessions` (really: too many *new* sessions this minute; wait a minute, key is NOT exhausted), `Signature has expired` (temp token too old: mint a new one). 3005 server error, 3007 audio too fast or chunk size, 3008 3-hour cap. | .../streaming/common-session-errors-and-closures |
| Usage / balance per key | **No documented endpoint** that returns remaining credit or usage for a key. Only the dashboard, and `Termination.session_duration_seconds` per session. | searched billing, streaming and API reference pages |

Versions: no SDK is needed. Node's built-in `fetch` and `WebSocket` (Electron 3x ships a Node with both) are enough, so **no new dependency** [rec]. To verify in code at build time: global `WebSocket` exists in the utility process of our Electron version.

## Design [rec]
- **Keys stay in main.** `subtitle-keys.ts` stores an array `{id, label, secret, addedAt}` encrypted as one blob with `safeStorage` async methods (same pattern and "no encryption means nothing saved" rule as `secure-store.ts`). Plain metadata (labels, order, exhausted flags, local usage) goes in a separate non-secret JSON file. The renderer only ever gets `{id, label, tail (last 4 chars), state, usage}`.
- **Opt-in.** New setting `subtitleEngine: 'local' | 'cloud'`, default `local`. Choosing cloud needs a confirm dialog that states audio of the call goes to AssemblyAI (US company, third party) and may cost money after free credit. No socket is opened while it is `local`.
- **Where the network is.** Main mints temporary tokens (`fetch`, 60 s expiry, key never leaves main). The utility process (which already owns the audio port) opens the WebSocket with the token and streams PCM; main is not in the audio path. Raw keys are never sent to the worker or renderer. [dec: because the worker already receives the PCM port; moving audio through main would add copying.]
- **CSP unchanged.** Network calls are from main and the utility process, not the renderer, so `connect-src` gets no new origin [rec, strictest option].
- **Cost control.** Session billing is by open time, so a source opens a session on first non-silent chunk (RMS gate) and sends `Terminate` after 20 s of silence or when subtitles stop; at most 3 sources (existing stream cap). Session count is also kept under 5 per minute per key.
- **Rotation (pure, unit-tested `key-pool.ts`).** Order is the user's list. Pick the first key that is `ready`. On `Insufficient funds`, `Invalid API key`, `API key is disabled` or `No metronome account` mark it `exhausted` or `invalid` with a reason and time; on `Too many concurrent sessions` mark `cooldown` for 60 s; on network error retry with backoff, no state change. Switch happens on the next session open, so the call and the subtitles continue. When no key is usable: status falls back to the local engine (starts it if the model is installed) and shows a notice. Exhausted flags clear when the user clicks "Re-check", edits the key or on the 1st of the next month (local reminder only, since credit does not reset monthly).
- **Usage per key.** Shown: audio seconds and billed session seconds counted locally per key and month (from `Termination`, with a local estimate if the socket drops), labelled "counted by HostBridge on this PC only". Estimated spend = billed hours x model price, labelled "estimate". Remaining credit is **not shown** because no API provides it; the UI says "Remaining credit: see the AssemblyAI dashboard" with no link-out unless you want one.
- **UI (Settings > Subtitles).** Engine radio (local default / cloud with warning), key list with add (label + key, field cleared and write-only after save), rename, remove, move up/down, status chip per key, usage lines. Subtitle indicator shows "Cloud" (distinct colour and text, not just colour) when the cloud engine is active, and "Cloud keys used up, using local" on fallback.
- **IPC** (all in `packages/shared`: `IPC` constants, Zod schemas, `HostBridgeApi`): `subtitleEngineGet/Set`, `subtitleKeysList`, `subtitleKeyAdd` (label, key), `subtitleKeyUpdate` (label), `subtitleKeyRemove`, `subtitleKeyMove`, `subtitleKeysRecheck`. Status schema gets `engine` and `fallbackReason`.
- Model choice: default `universal-streaming-english` ($0.15/h, so $50 is about 330 hours per key) unless you prefer the 3.6 Pro model [question below].

## Files
New: `main/subtitles/key-store.ts`, `key-pool.ts`, `cloud-session.ts` (worker side WebSocket, pure parser for messages), `token.ts`, tests for each; `packages/shared/src/subtitle-cloud.ts`; `renderer/.../SubtitleCloudKeys.tsx`.
Edit: `service.ts`, `worker.ts`, `ipc.ts` (subtitles), `packages/shared/src/ipc.ts` and `index.ts`, preload, `SettingsDialog.tsx`, subtitle indicator in the call view, `ipc.test.ts`, `preload/index.test.ts`, `docs/PROJECT_STATUS.md`.
Not touched: auto-update work, CSP, local engine code path.

## Risks
- Third-party audio leaves the PC (mitigated: opt-in, labelled, off by default). Other call participants' voices are also sent; the existing subtitle notice to participants must say "cloud" when active [rec].
- Insufficient-funds detection depends on error text; unknown 1008 text is treated as "key unusable", never as retry loop.
- Credit can go negative if a session is not terminated (docs warn); we always `Terminate` and cap with idle close.
- Real behaviour with a real key cannot be tested without a key from you; tests use a fake server. I will say plainly what was not verified live.

## Approvals needed
1. Go-ahead on this plan and ADR-0018. 2. Confirm no new dependency (use built-in fetch/WebSocket). 3. Default model. 4. You supply a free-tier key yourself later for a live check (I will never enter or store one).
