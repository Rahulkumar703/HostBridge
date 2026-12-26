# ADR-0022: The answer context is visible and editable in settings

Status: Replaced by ADR-0034 on 2026-12-25 (feature removed)
Date: 2026-12-19
Relates to: ADR-0019 (changes its "context stays in main, the page only gets status" decision and the size caps). Spec: `docs/product/REALTIME_ANSWERS.md`.

## Context

ADR-0019 kept the four context fields (introduction, resume, project, instructions) write-only: the page saw only lengths. Users could not see or correct what they had saved. Limits were also small for a real resume, and an empty instructions field gave generic, unstructured answers.

## Decision

**[decision]**
1. New channel `answers:get-context` (`AnswersApi.getContext(): Promise<AnswerContext>`) returns the stored fields, empty strings when none. It goes through `handle()` (sender check, no payload) and the preload parses the result with `answerContextSchema`.
2. Limits (single constant `ANSWER_CONTEXT_LIMITS`): introduction 4,000, resume 20,000, project 20,000, instructions 16,000.
3. `DEFAULT_ANSWER_INSTRUCTIONS` (shared) is used when stored instructions are empty; a non-empty value replaces it exactly.
4. A fixed introduction rule outside the editable text makes introduction questions return the saved introduction verbatim.
5. Resume plus project are cut to 14,000 characters per request in proportion, with a marker. Introduction and instructions are never cut. Only sizes are logged.

## Alternatives

- Keep write-only (ADR-0019): rejected, the user wants to see and edit their own text at any time.
- Return the context with the settings object: rejected, it would put large text in every settings read.
- Cut the whole prompt evenly: rejected, it could damage the introduction that must be word for word.

## Consequences

- The renderer holds the context text while the settings page is open; it must not store it elsewhere.
- Larger prompts use more tokens; the budget keeps Groq free-tier requests small.
- Old saved files still load (smaller than the new limits).

## Security notes

- The context is returned only to the trusted main frame (sender check) and shown only in settings.
- It is never logged (logs carry lengths only) and is sent only to the chosen AI provider, as before. Storage stays encrypted with `safeStorage`.
- Transcript and context stay treated as data, not instructions.
