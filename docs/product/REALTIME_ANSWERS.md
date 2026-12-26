# Realtime answers (spec)

> **Removed on 2026-12-25 (ADR-0034).** The app no longer makes AI answers; ChatGPT in the built-in browser does this. Kept as a record only.

_Written 2026-12-06. Amended 2026-12-07 (RA-11 and autoAnswer; answers shown in the subtitle list). Status: **partly built in code** (core, keys and UI exist, uncommitted); **not verified** in the real app, E2E not run. Current state: `docs/PROJECT_STATUS.md`. Answer history: `docs/product/SUBTITLE_HISTORY.md`, ADR-0021._

Labels used below: **[decision]** = you decided it, **[recommendation]** = my suggestion, **[unverified]** = a fact I could not confirm from an official source. `requirement.md` has no requirement for subtitles or AI answers, so this is a **new requirement** (IDs `RA-xx`). Design reasoning: ADR-0019. Related: ADR-0016 (local subtitles), ADR-0018 (AssemblyAI cloud subtitles).

## 1. What it is (plain words)

While subtitles run, other people's spoken questions appear as text lines. This feature sends that **text only** (never audio) to an AI model and shows a short suggested answer as a row inside the subtitle list, as soon as the question is finished. The answer is based on four things you write once: **Introduction, Resume, Project and Custom instructions**. It is off until you turn it on.

Your own voice is never transcribed by the app, so only other people's speech (and shared-screen sound) can trigger an answer.

## 2. Decisions

| # | Topic | Decision |
|---|---|---|
| 1 | When it answers | **[decision]** "Questions only" by default; "Every line" is an option; an "Answer this" button works on any line |
| 2 | Shared-screen sound | **[decision]** counts as a source (a setting, on by default) |
| 3 | Other participants | **[decision]** the existing "subtitles are on" notice also says that answers are on |
| 4 | Gemini free tier | **[decision]** accepted, with a clear notice that Google may use free-tier data to improve its products; a paid key can be used instead |
| 5 | Context size | **[decision, changed by ADR-0022]** Introduction 4,000, Resume 20,000, Project 20,000, Instructions 16,000 characters (`ANSWER_CONTEXT_LIMITS` in `packages/shared/src/answers.ts`). Was 2,000 / 8,000 / 6,000 / 2,000. |
| 6 | Screen capture | **[decision]** answers are rows in the subtitle list, inside the app window, so they are excluded from capture (ADR-0006) like the rest of the window |
| 7 | Models | **[recommendation]** main: Gemini 3.5 Flash-Lite with minimal thinking; fallback: Groq `openai/gpt-oss-20b`. **[decision]** OpenRouter is not included. Ids live in one editable catalog |

## 3. Requirements

| ID | Requirement |
|---|---|
| RA-01 | Off by default. Turning it on needs a confirmation that names the provider and says that transcript text and the four context fields are sent to it. Audio is never sent. |
| RA-02 | Runs in the main process. Keys never reach the renderer. **[decision, changed by ADR-0022]** The four context fields are returned to the settings page only through `answers.getContext()` so the user can see and edit them; elsewhere the renderer receives only status and answer text. |
| RA-03 | Only final subtitle lines are used. The worker sends main a copy of each final line only while answering is on. |
| RA-04 | A line becomes a question to answer after its speaker pauses (about 0.6 s with no new line from that source). Lines from the same source in that window are merged first. |
| RA-05 | "Questions only" uses a pure function: ends with `?`, starts with a question word or helping verb (English, plus common Hindi markers such as kya, kaise, kyun), or asks "tell me about…". "Every line" skips the check. |
| RA-06 | "Answer this" on any subtitle line triggers an answer manually, even when the check says no. |
| RA-07 | One answer in flight at a time. A new question cancels the running one (abort) and starts with the merged text. Leaving the call, stopping subtitles or turning answering off aborts too. |
| RA-08 | The prompt is built as: system rules, Custom instructions, Introduction, Resume, Project (stable text first so providers can cache it), then recent history, then the question. Fields are capped at the sizes in section 2; the UI shows a counter. |
| RA-09 | History is the last 6 question-and-answer pairs or about 2,000 characters of transcript, whichever is smaller. Memory only; cleared when the call ends. |
| RA-10 | The answer streams in. Pieces are sent to the window in batches about every 80 ms; the batch timer runs only while a stream is open. Output is limited to about 250 tokens. |
| RA-11 | **Amended 2026-12-07 [decision].** There is no separate answer panel. Each answer is a row inside the subtitle list (gold-tinted, full width, left-aligned) that shows the question, the streamed answer, which provider, key name and model answered, and the buttons **Cancel** (while streaming), **Copy** and **Dismiss**. Lines and answers share one live region for screen readers. A new setting **Answer automatically** (`autoAnswer`, default **off**) controls whether questions are answered on their own; off means only "Answer this line" works. Details: `docs/product/SUBTITLE_HISTORY.md` SH-01 to SH-05 and SH-52. |
| RA-12 | The context fields are stored encrypted with Electron `safeStorage`, like the API keys. They are never logged. |
| RA-13 | Nothing is logged except status codes and timings. No transcript, context or key text in any log. |
| RA-14 | No timers, listeners or network connections while the feature is off or idle (NFR budgets, `performance.md`). The code is loaded only when the feature is turned on. |
| RA-15 | Errors are plain sentences with a next step. Never the provider's raw error. |

## 4. Providers and several keys per provider

Providers: **Gemini** (its own API), **Groq** (OpenAI-style, `chat/completions` with streaming). **[decision]** OpenRouter is left out. Grok is paid only (no free tier found) and can be added later as another OpenAI-style entry. Each provider has its own tab in Settings, inside the planned "APIs & keys" area. One adapter for Gemini and one OpenAI-style adapter cover all of them.

### Several keys and switching when one runs out (RA-20 to RA-27)

| ID | Requirement |
|---|---|
| RA-20 | Every provider can hold **several keys**, in order, each with an on/off switch, a name and a state badge. They are stored encrypted, one file per provider, using the same key manager as the AssemblyAI keys (acquire, report, states ready, exhausted, invalid, cooldown). |
| RA-21 | A request uses the first key that is enabled and ready. |
| RA-22 | **Rate limited (HTTP 429):** the key goes into cooldown for the time in `Retry-After` (or 60 s if absent) and the **same question is retried at once with the next key**. |
| RA-23 | **Quota used up** (a 429 that says the daily or monthly quota is gone): the key is marked **exhausted** until the provider's reset time if it is given, otherwise it is checked again after 1 hour **[unverified: reset times differ by provider]**. The next key is tried at once. |
| RA-24 | **Rejected key (401 or 403):** the key is marked **invalid** and skipped until the user edits it. The next key is tried at once. |
| RA-25 | **Server error (5xx) or network error:** one retry with a short random delay on the same key, then the next key. This is not counted against the key. |
| RA-26 | When **every key of a provider** is unavailable, the next **provider** in the user's order is tried (order: Gemini, then Groq). When nothing is left, the panel says which providers are out and when the first key comes back. |
| RA-27 | The panel shows which key (by its name, never its value) and provider answered. Key values are shown masked and never leave the main process. |

**Limits are per project or organization, not per key.** Gemini applies rate limits per Google project and Groq per organization, so two keys from the same one share a limit and failover between them gains nothing. **[decision]** You will enter keys from different accounts, so each key has its own quota and this works like the AssemblyAI keys. The key form keeps a one-line tip: "Keys from the same Google project or Groq organization share one limit." **[Source: Gemini rate-limit docs and Groq rate-limit docs via Context7, 2026-12-06.]**

## 5. Privacy and safety

- What is sent: the transcribed question text, recent history, and the four context fields. Audio is never sent.
- Gemini's free tier may use data to improve Google's products (pricing page, 2026-12-06). The confirmation says so.
- Other participants are told answering is on (decision 3). This text is added to the existing subtitle notice.
- Key and field storage follow `electron-security.md`: `safeStorage` async methods only, never in files in plain text, logs or `localStorage`.

## 6. Plan (phases)

| Phase | Work | Tests |
|---|---|---|
| P0 | This spec and ADR-0019 approved | n/a |
| P1 | Core with no UI. `packages/shared/src/answers.ts` (Zod schemas, `AnswersApi`, IPC constants). `main/answers/`: `trigger.ts`, `prompt.ts`, `sse.ts`, `keys.ts` (several keys per provider, failover per section 4), `providers/gemini.ts`, `providers/openai-compat.ts`, `service.ts` | Unit tests: question check (English and Hindi), merging, prompt caps and order, SSE parsing with split chunks, error classification, key switching for 429 / quota / 401 / 5xx, provider fallback. Opt-in live timing test on real keys. |
| P2 | Wiring: the worker posts a text copy to main when answering is on; `answers/ipc.ts` through `handle()`; preload methods | Sender rules for new channels, abort on a new line, no timers when off (fake timers) |
| P3 | UI: provider tabs with key lists, four-field form with counters, privacy confirmation, answer panel, `ai:` lines, "Answer this" | Testing Library; screenshot at minimum window size |
| P4 | Memory and CPU measurement in `docs/performance/`, e2e with a fake provider | Measured numbers recorded with hardware and date |

## 7. Risks

- Model ids, free-tier limits and prices change quickly and the docs disagreed with each other in places. Ids go in one editable catalog, and Phase 1 measures real first-answer time on your keys. No speed figure is claimed here.
- Gemini's streaming response format may differ between API versions; confirm it with a live test before writing the parser.
- Groq's free limit (about 8,000 tokens per minute **[unverified]**) allows only a few answers a minute with a 4,000-token prompt; keep the context small and prefer Gemini first.
- Question detection on transcripts without punctuation can miss or over-trigger; the "Answer this" button is the safety net.
- The 1:1 audio call is already at 292 of 300 MB private memory; the lazy-loaded feature must be measured (P4).

## 8. Still open

- Whether other providers (a paid Grok key, for example) should be added in v1 or later.
- Final default order of providers (decided: Gemini, then Groq).
- Whether Custom instructions need presets (for example "short", "detailed") or stay free text.


## Context visibility, default prompt and size budget (ADR-0022)

**[decision]**
- **Stored where:** the four fields (introduction, resume, project, instructions) are in `answer-context.bin` in the user data folder, encrypted with `safeStorage`. Old files with smaller texts still load; texts above the new limits are rejected.
- **Visible:** `window.hostbridge.answers.getContext()` returns the saved fields (empty strings when none) to the settings page only. `getContextLengths()` stays for counters. Updates use `setContext` (omitted field = unchanged, empty string = clear). The text is never logged and is sent only to the chosen AI provider.
- **Limits:** introduction 4,000, resume 20,000, project 20,000, instructions 16,000 characters.
- **Default prompt:** `DEFAULT_ANSWER_INSTRUCTIONS` (shared, `answerPrompt.ts`) is a generic master prompt used when the stored instructions are empty. A non-empty value replaces it exactly. The settings page shows the default text and lets the user edit or reset it.
- **Introduction rule:** a short fixed line outside the editable text tells the model to return the saved introduction word for word for any "tell me about yourself" question, or to say it is not set up when empty.
- **Size budget:** resume plus project are limited to 14,000 characters per request (about 3,500 tokens) because the Groq free tier has a small tokens-per-minute limit. Above that, both are cut in proportion to their size and a marker is added. The introduction and instructions are never cut. Only sizes are logged (`answers.context.trimmed`).
