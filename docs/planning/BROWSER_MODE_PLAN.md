# Browser mode: architecture plan (built)

> **2026-12-25:** the start-screen button for a browser room (option (a) below) was built and removed again; the browser opens inside a call (ADR-0033, addendum 4).

_Written 2026-12-24. Status: approved by the user 2026-12-24; the browser itself is built (ADR-0033 is the record of what was decided). Section 3.3 (paste and send to ChatGPT) is built too, simpler than planned here: no "questions only" filter and no "send now" key (ADR-0033 addendum)._

## 1. What was asked (user request, 2026-12-24)

- A **browser mode**: a built-in browser (any website, ChatGPT first) whose logins are **kept between runs**.
- It looks like the call screen but with **subtitles only** (no video tiles).
- Two ways to open it: **(a)** on its own, as a room with a room code that others can join, or **(b)** inside an existing call.
- **Later step:** finished subtitle lines can be **pasted into ChatGPT and sent** (ChatGPT only), behind a user control like the existing auto-copy switch.
- Out of scope: downloads and other full-browser features.
- Goal: as fast as possible, negligible added delay.

## 2. What already exists (checked in the code, 2026-12-24)

| Piece | Where | Why it matters |
|---|---|---|
| One frameless window, toggle key, opacity, click-through, capture exclusion | `main/window.ts`, ADR-0006, ADR-0012 | The browser must live **inside this window**, so all of these keep working for free. |
| Subtitle engine in a utility process; text goes worker → preload port → renderer | `main/subtitles/*`, ADR-0016 | Text does **not** pass through main today. |
| Answer tap: worker posts a copy of each **final** line to main while answers are on | `main/subtitles/answer-tap.ts`, ADR-0019 | This is the fastest path to the browser: reuse it. |
| "When to answer" logic (question starters, fillers, pauses) | `main/answers/trigger.ts` | Reuse for "when to send to ChatGPT". |
| Auto-copy of each finished line (off by default) | `renderer/src/hooks/useSubtitles.ts` | The new paste/send control sits next to it. |
| Rooms with codes, app links, subtitle cards over LiveKit data | ADR-0007, ADR-0009, ADR-0030 | A browser room can be a normal room; no new server type needed for v1. |
| App-wide guard: every webContents may only navigate to the app itself; no new windows | `main/security.ts` | Must make **one narrow exception** for the browser view only. |

## 3. Recommended design

### 3.1 Where the browser lives (decision proposed)

Use Electron's **`WebContentsView`** (the replacement of the removed `BrowserView`), added as a child view of the existing main window. Not `<webview>` (Electron discourages it; it is slower and turns on `webviewTag`), not a second window (would break the single-window, toggle-key and capture-exclusion model).

```mermaid
flowchart LR
  subgraph Main window
    R[App UI - React renderer]
    B[Browser view - WebContentsView<br/>session persist:hb-browser]
  end
  W[Subtitle worker<br/>utility process] -- port: all lines --> R
  W -- tap: final lines only --> M[Main process]
  M -- lineSink --> P[Paste controller]
  P -- executeJavaScriptInIsolatedWorld --> B
  R -- placeholder rect, mode, controls --> M
  M -- setBounds / setVisible --> B
```

- **Saved logins:** the view uses its own persistent session, `partition: 'persist:hb-browser'`. Cookies and local storage stay on disk between runs and are **fully separate** from the app's own session (the app's tokens and CSP are never shared with websites).
- **Layout:** React draws an empty placeholder box where the browser goes. A `ResizeObserver` sends its rectangle to main (debounced to one per frame), and main calls `view.setBounds(...)`. On leaving browser mode main calls `setVisible(false)`.
- **Gotcha (important for the UI):** a native view is always drawn **on top** of the React page. Dropdowns, dialogs and toasts cannot cover it. While any React overlay is open over the browser area, main hides the view (or the overlay is placed outside the browser area).
- **Life cycle (decision Q-B5, 2026-12-24):** created lazily the first time browser mode opens. Kept alive while the mode is open (no reload, so the next paste is instant). By default it is **closed when you leave browser mode** (logins stay saved on disk). A Settings switch, **"Keep browser loaded", off by default**, keeps it loaded while the app runs, for instant reopening and pasting (costs memory, see 3.6). `view.webContents.close()` must be called on window close (Electron does not close child views by itself).
- **Hidden window:** `backgroundThrottling: false` on the view, like the main window, so pasting and ChatGPT's streaming keep working while the app is hidden with the toggle key.

### 3.2 The two ways to open it (recommendation)

| | (a) Own browser room | (b) Browser inside a call |
|---|---|---|
| How | "Start browser room" creates a **normal room** through the existing API and opens the call screen in **browser layout**: browser on the main stage, subtitle list beside it, small call bar (mic, leave). | A **Browser** button in the call controls switches the same call to browser layout; tiles shrink to a strip or hide. |
| Joiners | Join with the room code or app link like any room. They get voice and subtitles. Each joiner can open **their own** browser (their own logins). | Same. |
| Server change | **None** (decision Q-B4, 2026-12-24: joiners land in the normal call screen and press Browser; no `layout` field on rooms). | None. |

One layout component serves both, so (a) and (b) are the same code (rule: reuse components; the subtitle list is the existing `SubtitleRow` / timeline, not a new one).

**Subtitle sources in a room where you are alone (decision Q-B1, 2026-12-24):** your own voice **and** computer sound. The user asked to reuse the existing capture rather than add a new source. Checked in the code: it already exists. The "Subtitle my computer sound" switch (`subtitleMySound`, `hooks/useComputerSound.ts`, IPC `armComputerSound` in `main/ipc.ts`) captures Windows loopback sound **without a screen share** and feeds it to the local engine only, as source `share:computer`. It is never published to LiveKit, so others in the call do not get it. It needs subtitles to be on, which a browser room has, because it is a normal room. **Nothing new to build here**; the browser layout only shows the existing "Subtitle my own voice" and "Subtitle my computer sound" switches. (The plan's first version wrongly said this source did not exist.)

**Showing the browser to other people (decision Q-B2, 2026-12-24): never.** Each person opens their own browser with their own logins. No browser sharing, no frame capture, and no conflict with capture exclusion.

### 3.3 Paste and send to ChatGPT (later step, designed now so v1 does not block it)

**Fastest path (recommended):**

1. The worker emits a final line (already about 0.35 to 0.46 s after speech ends, ADR-0016).
2. The existing tap posts it to main (in-process message, under 1 ms). The tap gets a second sink, so it is on when **answers or browser paste** is on, and off otherwise (no copy of text exists while both are off).
3. Main's **paste controller** decides what to send (filters and timing below), then calls `view.webContents.executeJavaScriptInIsolatedWorld(worldId, ...)` (about 1 to 5 ms IPC).
4. In the page, a small **site adapter** (injected once per page load into a private isolated world, so the website's own scripts cannot see or call it) focuses the ChatGPT message box, inserts the text, waits for the send button to become enabled (React needs a frame or two), and clicks it.

**Added delay: about 10 to 50 ms** on top of the subtitle delay. The renderer is never on this path, and the clipboard is never touched (auto-copy and paste stay independent).

Why not the alternatives:
- `webContents.insertText` + `sendInputEvent(Enter)`: also fast, but needs the view to have keyboard focus, which would steal focus from the app UI. Kept as the fallback if the in-page way breaks.
- Sending through the renderer (React → IPC → main → view): one extra hop and depends on React being awake while hidden.
- Clipboard + Ctrl+V: overwrites the user's clipboard, needs focus, slower.

**Controls (a three-way switch next to auto-copy, per user, off by default):**
- **Off** / **Send**. ("Paste only" was built and then removed on 2026-12-25 at the user's request, ADR-0033.)
- **Which lines:** other people only (default) or also my own voice; optionally questions only (reuses `trigger.ts`).
- **When to send:** lines are collected and sent as **one message** after a short pause (reuse the trigger's pause logic), not one message per phrase. A window key "send now" sends what is collected at once (keymap already exists).
- **While ChatGPT is still answering** (its stop button is showing) new lines wait and are merged into the next message.
- **Visible state:** a small badge on the browser bar ("Sending to ChatGPT"), and a clear message if the adapter cannot find the message box ("ChatGPT page changed, paste is paused") instead of failing silently.

**Site adapter rules:** all ChatGPT page selectors live in **one file** with a fallback list, because ChatGPT changes its page often. The adapter runs only on `https://chatgpt.com/` (checked by main before every call). Text is passed as JSON data, never built into script source.

### 3.4 Security (needs `security-auditor` review before building)

- Browser view: `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, **no preload** (the website never gets `window.hostbridge`), devtools off in packaged builds.
- `security.ts`: the "navigate only to the app" rule stays for every webContents **except** the browser view, identified by its session (not by URL). The browser view may navigate to `https:` (and `http:` with a warning badge); `file:`, `javascript:`, custom schemes and the app's own scheme stay blocked.
- New windows from websites (`window.open`, login pop-ups): opened **inside the same view** or, for sign-in pop-ups that need `window.opener`, as a small child window in the same session that closes after login. No other new windows.
- Permissions for the browser session get their **own** handler: camera, microphone, screen, location, notifications, MIDI, USB and so on are **denied** in v1 (the app's own handler covers only the default session).
- Downloads: `will-download` is cancelled (out of scope).
- IPC: every new channel (bounds, mode, URL, paste settings) is validated with zod in `packages/shared`, sender checked like `subtitles/ipc.ts`. React never gets the view's webContents.
- "Clear browser data" button in Settings (cookies, storage, cache of `persist:hb-browser` only).
- Capture exclusion and opacity apply to the whole window, so they should also cover the view. **Verify in the spike** with a real capture tool.

### 3.5 Known risks

| Risk | Effect | Plan |
|---|---|---|
| **Google sign-in** refuses embedded browsers ("This browser or app may not be secure"). | "Continue with Google" on ChatGPT may fail inside the app. | Use ChatGPT email/password, Microsoft or Apple sign-in. Check in the spike. |
| ChatGPT's bot checks (Cloudflare) may show a check page to the Electron browser. | Extra step at first visit. | The user completes it by hand; the app never automates it. Check in the spike. The browser session's user agent can drop the "Electron/..." and app tokens so it reads as the Chromium it really is. |
| **OpenAI's terms** limit automated use of their website. | Paste-and-send automates the ChatGPT page on the user's own account; it could break or put the account at risk. | Off by default, user-controlled, one message per pause (no flooding), never reads or extracts ChatGPT's answers. The API-based answers (ADR-0019) stay the robust option. |
| ChatGPT changes its page. | Paste stops working. | One adapter file, fallbacks, clear "paused" message, unit tests on a saved sample page. |
| Native view over React overlays. | Menus hidden behind the browser. | Hide the view while overlays are open; design overlays outside the browser area. |

### 3.6 Cost (NFR budgets)

- A ChatGPT page is roughly **150 to 300 MB** of extra memory in its own process (to measure). That is on top of the call and subtitle budgets (ADR-0016: +180 MB with subtitles). **Needs a separate budget decision (Q-B3)**, like the subtitles one.
- CPU is near zero while idle; ChatGPT's streaming answer costs some rendering. Measure in the spike.
- No server, bandwidth or money cost: the browser talks to websites directly; media and text never pass through the API host.

## 4. Build order (proposal)

1. **Spike (1 to 2 days):** `WebContentsView` in the main window with `persist:hb-browser`; check sign-in on ChatGPT, logins survive a restart, capture exclusion covers the view, hide/show key, memory. Try the in-page paste and send on ChatGPT and time it.
2. **Browser layout v1:** placeholder + bounds, URL bar (back, forward, reload, address), browser layout in calls (b), "Start browser room" (a), security changes, Settings "clear browser data". Tests: unit (URL rules, IPC schemas, bounds), E2E (open mode, navigate, restart keeps a cookie on a local test page).
3. **Paste and send (ChatGPT):** tap second sink, paste controller (pure, injected timer, like `trigger.ts`), site adapter, controls next to auto-copy, badge and error state. Tests: controller unit tests, adapter against a saved local copy of the page structure, E2E against a local fake ChatGPT page.
4. Security review, performance measurement, docs (ADR-0033, `PROJECT_STATUS.md`).

## 5. Questions and answers

User decisions, 2026-12-24:

- **Q-B1, solo subtitles:** own voice and computer sound. Reuse the existing computer sound capture (no screen share, local only). It already works this way, so no change (see 3.2).
- **Q-B2, others see your browser:** never. Each person uses their own browser.
- **Q-B4, joiner layout:** a Browser button in the call is enough. No server change.
- **Q-B5, keep loaded:** a "Keep browser loaded" setting, off by default.

Still open:

- **Q-B3:** Memory budget for the browser view. Proposal: measure in the spike, then decide (like ADR-0016).

## Sources (checked 2026-12-24 through Context7, Electron docs)

- WebContentsView: https://github.com/electron/electron/blob/main/docs/api/web-contents-view.md
- BrowserView removed, migrate to WebContentsView: https://github.com/electron/electron/blob/main/docs/breaking-changes.md
- `partition` / persistent sessions: https://github.com/electron/electron/blob/main/docs/api/structures/web-preferences.md and https://github.com/electron/electron/blob/main/docs/api/session.md
- `insertText`, `executeJavaScriptInIsolatedWorld`, `sendInputEvent`: https://github.com/electron/electron/blob/main/docs/api/web-contents.md

Not checked yet (spike): Google and Cloudflare behaviour on chatgpt.com inside Electron 45.5.0, capture exclusion over a child view, the memory numbers, the exact ChatGPT page structure.
