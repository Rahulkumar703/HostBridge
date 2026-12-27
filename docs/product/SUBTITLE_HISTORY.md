# Subtitle history and answers in the subtitle list (spec)

> **Changed on 2026-12-25 (ADR-0034):** AI answers and the subtitle list are removed. History now saves subtitle lines only; answers saved earlier are still shown until they expire. What this page says about answers and the list is a record.

_Written 2026-12-07. Status: **built in code** (desktop app, not committed). **Not verified:** no check in the real installed or running app yet; E2E not run. Test results are in `docs/PROJECT_STATUS.md`._

Labels used below: **[requirement]** = from your original brief (`requirement.md`); **[decision]** = you decided it (date given); **[recommendation]** = my suggestion, not yet approved; **[unverified]** = a fact I could not confirm from an official source. Design reasoning: ADR-0021. Related: ADR-0016 (local subtitles), ADR-0018 (AssemblyAI cloud subtitles), ADR-0019 and `docs/product/REALTIME_ANSWERS.md` (AI answers), ADR-0006 (capture exclusion), ADR-0009 (room lifecycle).

## 1. What it is (plain words)

Two things now share one list in the subtitle panel:

- **Subtitle lines**: what other people say (and shared-screen sound), one line per finished phrase.
- **Answers**: short AI suggestions for a question (see `REALTIME_ANSWERS.md`). They are shown as full-width rows in that same list.

A **history** can keep those lines and answers on your PC, so a room owner can search them, copy them or export them later. History is **on by default** (since 2026-12-27, before that off) and only exists for rooms **you own** (and direct-call rooms, see 2.8). Nothing is sent to the server for it.

## 2. Requirements

### 2.1 Answers in the subtitle list

| ID | Requirement | Source |
|---|---|---|
| SH-01 | An answer is a row inside the subtitle list: gold-tinted, full width, text left-aligned. It is not a separate panel. | [decision] 2026-12-07 |
| SH-02 | Each answer row has buttons: **Cancel** (while it is still being written), **Copy**, and **Dismiss**. | [decision] 2026-12-07 |
| SH-03 | Lines and answers are announced by **one** screen-reader live region, so a screen reader does not read two lists. | [recommendation] |
| SH-04 | **Dismiss** removes the answer from the list only. A dismissed answer that was completed stays in the saved history (if history is on). | [decision] 2026-12-07 |
| SH-05 | A **cancelled** or **failed** answer is never saved. Only completed answers are. | [decision] 2026-12-07 |

### 2.2 What is saved, and where

| ID | Requirement | Source |
|---|---|---|
| SH-10 | History is saved **only for rooms the signed-in user owns**. For any other room, nothing is written. | [decision] 2026-12-07 |
| SH-11 | Saved entries are: finished subtitle lines from other people, finished lines of shared-screen sound, and completed answers. Partial (still changing) lines are not saved. Your own voice is never transcribed, so it cannot be saved. **Amended 2026-12-24:** since "Subtitles for my voice" exists (1.5.0), your own finished lines are saved too while that switch is on (the same lines you see live), so lines with no answer are kept. With the switch off they are not transcribed and not saved. An answer shows its question inside the answer block only when the question is not among the saved lines since the previous answer (history popup and subtitle cards use one rule, `answersWithUnspokenQuestion`). | [decision] 2026-12-07; amended by the user's request 2026-12-24 |
| SH-12 | Storage: one file per account and room, at `userData/history/<hash>.hbh`. The file name is a SHA-256 hash of the account and the room code (first 32 hex characters), so the name shows nothing readable. | Built (`apps/desktop/src/main/history/store.ts`) |
| SH-13 | Each batch of entries is encrypted with Electron `safeStorage` before it is written. Each line of the file is one encrypted batch, so a damaged line loses only that batch. | [decision] 2026-12-07 (per-batch encryption) |
| SH-14 | If the operating system cannot encrypt (`safeStorage` not available), **nothing is written**. The feature then does nothing. **[unverified]** whether the settings show a message in that case. | [recommendation], built |
| SH-15 | Entries are text only: the speaker's display name, the text, the time, and for answers the question and the model name. No audio, no keys, no room code in clear text inside the file. | [recommendation], built (`packages/shared/src/history.ts`) |

### 2.3 Limits

| ID | Requirement | Source |
|---|---|---|
| SH-20 | At most **2,000 entries per room**. Oldest entries go first when the limit is passed. | [decision] 2026-12-07 |
| SH-21 | At most **1 MB per room**. | [decision] 2026-12-07 |
| SH-22 | At most **20 MB for all history files together**. When passed, the oldest entries of the largest files are trimmed first. | [decision] 2026-12-07 |
| SH-23 | Entries older than **24 hours** are removed (age limit). | [decision] 2026-12-07 |
| SH-24 | Text longer than 4,000 characters is cut before saving (one entry is never larger than that). | Built (`HISTORY_LIMITS.maxTextLength`) |

### 2.4 When history is deleted

| ID | Requirement | Source |
|---|---|---|
| SH-30 | **End room**: the history of that room is deleted at once. If the delete fails, the next refresh removes it (SH-32). | [decision] 2026-12-07; built (`historyCleanup.ts`) |
| SH-31 | **Age**: at app start, entries older than 24 hours are removed from every file. | [decision] 2026-12-07; built (`pruneAge`) |
| SH-32 | **Prune**: after a **successful** "My rooms" refresh, history of rooms that are no longer live is deleted. A failed refresh deletes nothing. | [decision] 2026-12-07; built |
| SH-33 | **Sign-out**: the history of that account is deleted. | [decision] 2026-12-07; built (`history.signedOut()` in `main/ipc.ts`) |
| SH-34 | **Turn off and delete**: turning **Save history** off asks "Delete saved history too?" and deletes all history files of this PC when you say yes. | Built (`SubtitlePrefToggles.tsx`) |

### 2.5 Owner's history view and export

| ID | Requirement | Source |
|---|---|---|
| SH-40 | Owner Controls has a **History** view with: search, **Copy all** (whole room history to the clipboard), and **Export .txt**. | [decision] 2026-12-07 |
| SH-41 | **Export .txt is not encrypted.** The file is plain text on disk, and the app shows a warning before the export is written. | [decision] 2026-12-07 (export allowed, with warning) |
| SH-42 | Export and copy happen in the main process. The page sees only the result (count, file name), not the stored batches. | [recommendation], built |

### 2.6 Switches

| ID | Switch | Default | Note | Source |
|---|---|---|---|---|
| SH-50 | Auto copy finished lines | on (since 2026-12-27) | Each finished subtitle line goes to the clipboard. | [decision] 2026-12-07 |
| SH-52 | Answer automatically | off | One switch for answers (Settings > AI, `enabled`): on = answers enabled and automatic; the manual "Answer this line" also works while it is on. Off = no answers. See RA-11 in `REALTIME_ANSWERS.md`. | [decision] 2026-12-07 |
| SH-53 | Save history ("Save captions on this PC") | on (since 2026-12-27, ADR-0021 amendment; the notice below is asked only of people whose older settings have it off and never confirmed) | Saves lines and answers together (no separate answers switch; an old `saveAnswers` key is ignored). The first time you turn it on, a **privacy notice** must be confirmed. Without that, the switch cannot be on. | [decision] 2026-12-07 |

Settings are stored per PC. **[known gap]** The call's copy of these preferences refreshes when Settings closes, not at once.

### 2.7 Other people in the room

| ID | Requirement | Source |
|---|---|---|
| SH-60 | When someone turns subtitles on and the owner saves history, the chat notice adds: "(subtitles are saved on the owner's PC)". The same notice says "(AI answers are on)" when answers are on. | [decision] 2026-12-07; built (`ChatPanel.tsx`) |

### 2.8 Amendment 2026-12-21: rooms from a direct call

| ID | Requirement | Source |
|---|---|---|
| SH-70 | History is saved for rooms you own **and** for rooms you started or joined from a direct (one-to-one) chat call. A direct call room is a normal room; the other person did not create it, but both keep their own copy. Group-room chats (ADR-0028) and rooms joined by typing a code stay owner-only. | [decision] 2026-12-21; built (`App.tsx`, `messaging/directCall.ts`) |
| SH-71 | Storage is unchanged: each person's PC only, encrypted, never sent to the server (no server field added). The renderer finds such rooms from the call invitations of direct chats plus the calls started this session. | [decision] 2026-12-21 |
| SH-72 | The prune after a My rooms refresh keeps the history of these rooms even when they are not in My rooms. They go at the 24 h age limit, End room (owner), "Delete" in the list, or sign-out. The callee sees them in the chat Attach popup (Subtitles tab) and in My rooms under "Saved subtitles from calls". | [decision] 2026-12-21 |
| SH-73 | Amendment 2026-12-21: the call-time sharing path is gone. Saved subtitles are shared as text from the chat Attach popup (Subtitles tab) and Settings > My rooms (Share subtitles dialog: multi-select search, include answers switch). | [decision] 2026-12-21 |

## 3. Known gaps (not built, on purpose or not yet)

- Direct-call codes are read from the loaded invitation messages; after a restart a very old invitation that is no longer loaded is not recognised, so its history is pruned at the next My rooms refresh. [known gap]

- **No indicator on video tiles** that history is being saved. Only the chat notice (SH-60) and the settings tell people. [known gap]
- **Preferences refresh when Settings closes**, not live. A switch changed while a call is running applies only after Settings closes. [known gap]
- **Not verified in the real app**: the look of the answer rows, the history view, the privacy notice, the export warning, and the behaviour at the minimum window size (640 x 420).
- **Export file is not encrypted** by design (SH-41). Copying or sharing that file exposes the text.

## 4. Privacy summary (plain words)

- Nothing is saved unless the owner turns **Save history** on, confirms the notice, and owns the room.
- The saved file is encrypted by the operating system's key store (SH-13). **[unverified]** how strongly Windows ties this key to the Windows user account; to confirm from Electron's `safeStorage` documentation before a release.
- The **export** is plain text (SH-41). The owner decides where it goes.
- Logs hold counts and sizes only (for example the number of entries saved), never the text. **[recommendation]**, built in `history/store.ts`.
- Other participants are told that history is saved on the owner's PC (SH-60).

## 5. Verification status

| Item | Status |
|---|---|
| Code exists (main, shared, renderer, tests) | Yes (uncommitted) |
| Unit tests written | Yes (`history/*.test.ts`, `history.test.ts`, `HistoryUi.test.tsx`, `useHistoryRecorder.test.tsx`) |
| Run in the real app | **No** |
| E2E run | **No** |
| Measured memory and CPU with history on | **No** |
