# Realtime answers: live provider check (2026-12-06)

Run with `apps/desktop/src/main/answers/live.test.ts` (opt-in: `HB_LIVE=1`, keys in `HB_GEMINI_KEY` and `HB_GROQ_KEY`; skipped by default). It uses the real adapters and the real prompt builder with made-up sample context (about 3,000 characters: instructions, introduction, resume, project) and three interview-style questions (one English-Hindi mix). One run each, from one home PC and network. This is a small sample, not a benchmark.

| Provider and model | First token (ms, 3 questions) | Total (ms) | Bad key |
|---|---|---|---|
| Gemini `gemini-3.5-flash-lite` | 906, 1977, 1594 (median 1594) | 1102, 2178, 1871 | HTTP 400, classified invalid |
| Groq `openai/gpt-oss-20b` | 169, 494, 387 (median 387) | 254, 569, 466 | HTTP 401, classified invalid |

What this confirmed (it was unverified before): the Gemini id `gemini-3.5-flash-lite` exists and streams through the native `streamGenerateContent` adapter; Groq `openai/gpt-oss-20b` streams with `reasoning_effort: low`; both adapters parse the real stream; both classify a bad key as invalid.

What it did not test: 429 and quota-used-up body shapes (the classifier is still a guess for those), the Groq free limit with a full 4,000-token prompt, many requests in a row, Hindi answer quality, and any run inside the packaged app.

Answer quality (reading 3 answers each): both gave short, spoken-style answers in the first person and followed the 60-word custom instruction loosely (answers were 270 to 350 characters). When the context did not cover the question (the "hardest technical problem"), both added plausible details that were not in the sample context. The prompt rule "never invent personal facts" is not enough on its own, which is a prompt-tuning item for later.
