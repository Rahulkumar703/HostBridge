# ADR-0021: Local encrypted subtitle history, and answers in the subtitle list

Status: Accepted (user decisions 2026-12-07); built in code, not verified in the real app
Date: 2026-12-07
Relates to: ADR-0016 and ADR-0018 (subtitles), ADR-0019 (answers), ADR-0006 (capture exclusion), ADR-0009 (room lifecycle), ADR-0013 (guests). Spec: `docs/product/SUBTITLE_HISTORY.md`, `docs/product/REALTIME_ANSWERS.md` (RA-11 amended).

## Context
- Owners of a room want to keep what was said and suggested in a call, to search it, copy it, or export it later.
- Subtitle lines and AI answers both appear in the subtitle list in the renderer (the page). Answers are shown as rows in that list, not in a separate panel (decision 2026-12-07).
- The history must be saved only for rooms the user owns, and must be deleted when the room ends, when the account signs out, and after a time limit.
- The renderer is the only place that knows the room code and the speaker names as shown in the call. Main (the privileged process) receives subtitle text from the worker, but not the room code or the display names.
- Subtitle text is personal. A plain-text file on disk would be easy to copy by accident.

## Decision
- **Where it is saved:** a main-process history store (`apps/desktop/src/main/history/`). The renderer sends each batch of finished entries through one validated IPC channel (`history:append`, sender and payload checked by `handle()`). The renderer also sends the room code and the account is known to main from sign-in.
- **Encryption:** each batch is encrypted with Electron `safeStorage` before it is written. Each file is one history per account and room, named by a SHA-256 hash of account and room code (first 32 hex characters). Each line of the file is one encrypted batch (base64), so a damaged line loses only that batch. If `safeStorage` is not available, nothing is written.
- **Which rooms:** only rooms the signed-in user owns.
- **Limits:** 2,000 entries per room, 1 MB per room, 20 MB for all files, 24 hours maximum age. Oldest entries go first.
- **Deletion:** on End room (per room), after a successful "My rooms" refresh (prune of rooms no longer live), at app start (age), and on sign-out (that account). "Delete saved history too?" when Save history is turned off deletes all files of this PC.
- **Export:** owner-only Export .txt. The export is **not encrypted** and the app warns before writing it (decision 2026-12-07). Copy all uses the clipboard from main.
- **Switches:** Auto copy finished lines, Answer automatically, Save history. All default off (see the amendment below for what each covers). Save history needs a confirmed privacy notice first.
- **Logs:** counts and sizes only, never the text.

## Alternatives considered
- **A tap in the main process on the subtitle worker's output (instead of the renderer sending batches).** Rejected: main does not know the room code or the speaker names as shown in the call. Adding them would mean main tracks call state that today lives in the renderer, which widens the privileged side.
- **Plain text file (JSON) on disk.** Rejected: anyone with access to the user's folder could read the call text. Encryption costs little.
- **Server-side storage (the API keeps the history).** Rejected: it would put call text on a server, against the rule that media and personal content stay on the PC, and it needs a new data store and retention rules that are not planned. Not needed for the use case (the owner's PC).
- **One encrypted file for everything.** Rejected: deleting one room or one account would need rewriting everything, and a damaged file would lose all history.

## Consequences
- **Good:** nothing is saved by default; the owner controls it; text is encrypted at rest with the OS key store; each room is separate and deleted on its own; the limits bound disk use.
- **Bad:** the export is plain text (by owner choice); history exists only on the owner's PC, so a lost PC loses it; the feature depends on OS encryption being available.
- **Privacy:** other participants see a chat notice ("subtitles are saved on the owner's PC") when someone turns subtitles on with saving on. There is **no indicator on video tiles** yet (known gap).
- **Unknowns:** [unverified] how the Windows key store scopes `safeStorage` keys (to the Windows user account, to be confirmed from Electron's documentation before a release); the memory and CPU cost of saving with subtitles and answers on (not measured).

## Verify later
- Real-app check: saving, End room deletion, the 24-hour age removal (short time in a test build), sign-out deletion, the export warning, and the history view at 640 x 420.
- Electron `safeStorage` on Windows: key scope and what happens when the OS user changes (from current Electron docs, via Context7).
- Memory and CPU with history on, recorded in `docs/performance/`.

## Amendment 2026-12-21: one Save history switch, merged answer switch, direct-call rooms
- **Save history** saves lines and answers together. The separate "Save answers too" switch (`saveAnswers`) was removed; an old `saveAnswers` key in a settings file is ignored. [decision]
- **Answer automatically** is now the one switch for answers (Settings > AI, `enabled`). On means answers are enabled and automatic; the manual "Answer this line" button also works while it is on. `autoAnswer` stays in the schema only so old files parse; the UI and controller no longer use it. [decision]
- **Which rooms:** also rooms started or joined from a direct chat call; both people keep their own local copy (SH-70 to SH-72 in `docs/product/SUBTITLE_HISTORY.md`). Group-room chats and typed-code joins stay owner-only. [decision]

## Amendment 2026-12-27: saving and auto copy start on
- **[decision, yours]** From the next release a new person starts with **Save captions on this PC** and **Auto copy finished lines** on. This replaces "All default off" above, and "nothing is saved by default".
- **[decision]** With saving on from the start, the privacy question is no longer asked first (`historyNoticeAccepted` starts true). The switch itself says that it keeps what everyone says, and others in the call still get the chat line "captions are saved on the owner's PC". Main still refuses to save when the notice is marked as not confirmed.
- **Older versions:** saved settings win. Whoever ever changed a captions setting keeps every value from then, and is still asked before saving is turned on.
- **Risks:** other people's words are now kept without the owner having chosen it (encrypted, up to 24 hours, this PC only). Auto copy replaces the clipboard while captions run, also something the person copied on purpose.
