# ADR-0034: AI answers removed, captions only, Settings as tiles

Status: Accepted 2026-12-25 (built, uncommitted)
Date: 2026-12-25
Replaces: ADR-0019 (AI answers), ADR-0022 (answer context). Changes: ADR-0021 (history no longer gets answers), ADR-0023 (where Servers sits), ADR-0033 (the list view is gone).

## Context

ChatGPT now runs inside the app and gets the subtitles by itself (ADR-0033). You decided to rely on that and asked to remove Groq and Gemini. You also asked for settings that a beginner understands: similar options together, tile-like, the most used options at hand and the rest in Settings, and no leftover code.

## Decision

**[decision, yours]**

1. The AI answers feature is gone: the Groq and Gemini connections, their keys, the context fields (introduction, resume, project, instructions), the prompt, "Answer this line", and the AI, Context and APIs & keys pages.
2. The subtitle panel (drawer or side list) is gone. Subtitles are captions over the picture or the website.
3. Settings opens on tiles, one for each kind of setting.

**[decision, made for you while you were away; easy to change]** 4. **Pages:** Sound & video; Subtitles; ChatGPT & browser; Window & privacy; Alerts & sounds (first called Call alerts); My rooms; Keyboard shortcuts; Server; About & updates. Your account opens from your name at the top. 5. **Everything about subtitles is on one page:** whose voice, the speech engine (with the local model and the AssemblyAI keys inside their own card), copy and save. "Send subtitles to ChatGPT" moved to ChatGPT & browser. 6. **Call options:** the sliders button in the call bar (it was "Video quality") now holds what people change during a call: microphone, speaker, camera, whose voice gets subtitles, video quality, and a way to All settings. 7. **Removed as doubles:** the microphone and camera switches in Settings (the call bar has them), "Video resolution" (it was not remembered and overlapped with camera quality; the camera sends 720p at most now, 1080p is gone), and "Rotate keys" for AssemblyAI (keys always take turns, as the default was). 8. The three shortcuts for questions and answers are gone.

## What stays

- AssemblyAI subtitles and their keys.
- **Old answers can still be read:** answers in saved history (24 hours at most) and in subtitle cards already sent in chats show as before. New ones are never made or sent.
- An older HostBridge in the same call may still announce "AI answers are on" for its user. We still show that, because that person's app does send words to an AI.
- Saved settings files of older versions load; fields that no longer exist are ignored.

## Left on the PC

The files `answer-keys-groq.bin`, `answer-keys-gemini.bin`, `answer-settings.bin` and `answer-context.bin` in `%APPDATA%\@hostbridge\desktop` are never read again. They are encrypted and yours, so the app does not delete them. Delete them by hand, and revoke the keys at Groq and Google if you no longer use them.

## Alternatives

- Hide the feature behind a switch: rejected, it keeps the code, keys and settings you wanted gone.
- Keep the list as a second view: rejected, you said the panel takes too much room, and two views double the layouts to test.
- Keep tabs and only regroup them: rejected, ten tabs do not fit at 640x420 and a scrolling strip hides half of them.

## Consequences

- Less code and one place fewer where call text leaves the PC. Call text now leaves only through AssemblyAI (if chosen) and ChatGPT (if switched on).
- **Lost:** clicking a line to copy it and reading earlier lines during the call. "Auto copy finished lines", saved history and the chat's subtitle cards remain.
- Answers from ChatGPT are not saved in HostBridge's history; they stay in your ChatGPT account.
