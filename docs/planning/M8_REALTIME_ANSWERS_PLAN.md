# M8: Realtime answers and APIs & keys (build plan)

> **Removed on 2026-12-25 (ADR-0034).** Kept as a record only.

_Written 2026-12-06. Spec: `docs/product/REALTIME_ANSWERS.md` (RA-01 to RA-27). Decision record: ADR-0019. Status: **in progress** (stage 1 started)._

Your decisions (2026-12-06): build the **APIs & keys** tab now (environment dropdowns, AssemblyAI keys moved in, Gemini and Groq key lists, the four context fields); the answer panel sits **under the subtitles**; you give Gemini and Groq test keys for one live speed and format check; OpenRouter is not included; keys come from different accounts.

## Stages

| Stage | Work (who) | Files (no overlap inside a stage) | Done when |
|---|---|---|---|
| 1a | Answers core, no wiring (electron-engineer) | new: `packages/shared/src/answers.ts`, `apps/desktop/src/main/answers/*` (+ tests); one export line in shared `index.ts` | trigger, prompt, SSE parser, key pool with failover, Gemini and OpenAI-style adapters, service logic pass unit tests with fake providers |
| 1b | API and LiveKit environment selection backend (electron-engineer) | `electron.vite.config.ts`, `main/config.ts`, new `main/environment-store.ts`, new `packages/shared/src/environments.ts`, IPC + preload for it, CSP source | the build bakes all env URLs, the chosen id is stored and applied at next start, default per build env, unknown id rejected, tests |
| 2a | Answers wiring (electron-engineer) | `main/subtitles/worker.ts` + `service.ts` (text copy to main), `main/answers/ipc.ts`, shared IPC, preload | worker forwards final lines only while on, IPC with sender checks, abort, no timers when off |
| 2b | "APIs & keys" UI (frontend-engineer) | `SettingsDialog.tsx`, new components for environment dropdowns, key lists (AssemblyAI moved, Gemini, Groq), four-field form, privacy confirmation | layout at minimum window size, tests |
| 3 | Answer panel under subtitles, `ai:` lines, "Answer this", participant notice (frontend-engineer) | `CallView.tsx`, `SubtitleControls.tsx`, new `AnswerPanel` | works with a fake provider end to end |
| 4 | Live check with your test keys, performance, security review, docs | `docs/performance/`, status file | first-answer time recorded, memory and CPU recorded, security-auditor review done |

Every stage ends with typecheck, lint, format and targeted tests; the full CI set runs before any push.
