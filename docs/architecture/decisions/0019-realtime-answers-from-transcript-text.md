# ADR-0019: Realtime answer suggestions from transcript text via cloud LLMs

Status: Replaced by ADR-0034 on 2026-12-25 (the feature was built, then removed)
Date: 2026-12-06
Update: the decision that the page never reads the context back, and the context limits, are changed by ADR-0022.
Relates to: ADR-0016 and ADR-0018 (subtitles and the key manager), ADR-0006 (capture exclusion). Spec: `docs/product/REALTIME_ANSWERS.md`.

## Context
You want an AI answer shown as soon as a question appears in the subtitles, guided by four fields you fill in (Introduction, Resume, Project, Custom instructions), using the fastest model with a free tier or trial, and several keys per provider that switch when one runs out. Subtitle lines are final-only, one per spoken phrase, and the text goes from the worker straight to the renderer today; main never sees it.

## Decision (proposed)
- A main-process `AnswerService` makes the provider calls, so keys and the four fields never reach the renderer. The worker sends main a copy of each final line only while answering is on (the renderer cannot inject text to the model).
- Text only, off by default, confirmation before first use, notice to other participants, no content in logs.
- Trigger: after a 0.6 s pause per source, questions only by default (pure function), manual "Answer this" always available; one request in flight, a new question aborts the old one.
- Two adapters: Gemini native streaming and an OpenAI-style streaming adapter (Groq, later Grok). Server-sent events are parsed by hand, so no new dependency.
- Several keys per provider, using the existing key-manager pattern: 429 means cooldown and retry the same question on the next key; used-up quota means exhausted until reset; 401 or 403 means invalid; all keys out means the next provider; all providers out means a plain message.
- Models (recommendation): Gemini 3.5 Flash-Lite with minimal thinking first, Groq `openai/gpt-oss-20b` second; OpenRouter is not included (you decided). Model ids sit in one editable catalog.

## Alternatives considered
- Renderer calls the providers directly: rejected (keys and context in the page, and the CSP forbids it).
- One provider only: rejected (free limits are small and per project or organization).
- Always answer every line: kept as a setting, not the default (cost, noise, rate limits).
- Send audio to a multimodal model: rejected (privacy, and the transcript already exists).

## Consequences
- Good: keys stay in main; works with free tiers; extra providers are small entries.
- Bad: transcript text and personal context leave the PC; Gemini's free tier may use data for product improvement; limits shared by keys of the same project or organization (you will use keys from different accounts).
- Risks: model ids and free limits change; no verified speed numbers; memory budget of the 1:1 audio call is nearly used up.

## Verify later
- First-answer time per provider on real keys (Phase 1 timing test).
- Gemini streaming response format and Groq reasoning-effort setting, from live calls.
- Memory and CPU with the feature on, recorded in `docs/performance/`.
