# ADR-0033: Browser mode in a separate view and session

Status: Accepted (user's go-ahead 2026-12-24: "design the app, architect it and start implementation"). Built on `feat/browser-mode` (not merged, not released).
Date: 2026-12-24
Requirements: F10 (FR-21), section 7.1 (SEC-07)
Plan and questions: `docs/planning/BROWSER_MODE_PLAN.md`

## Context

**User request:** a built-in browser (ChatGPT first, any website) with saved logins, shown like the call screen but with subtitles only. It opens as its own room with a code, or inside an existing call. Existing features must not break. Pasting subtitles into ChatGPT is a **later** step.

**User decisions (2026-12-24):** solo rooms subtitle your own voice and computer sound with the capture that already exists; nobody else ever sees your browser; joiners get a Browser button, with no server change; "Keep browser loaded" is a setting, off by default.

## Decision

1. **One `WebContentsView` inside the main window**, made on first use. The hide/show key, opacity, click-through and capture hiding belong to the window, so they cover it too.
2. **Own session** `persist:hb-browser`: logins stay on this PC, apart from the app's own session. The view has no preload, is sandboxed, and denies every download and every permission except one: writing sanitised content to the clipboard ("Copy" buttons). That is allowed only for the https page in the view itself, on screen, with the keyboard focus, within 5 seconds of a real click or key press. Reading the clipboard is always refused.
3. **The app-wide navigation lock stays.** Only contents that belong to the browser session are exempt, and those may open `http` and `https` only. They are recognised by session, never by address.
4. **The page never touches the website.** It sends checked messages (`packages/shared/src/browser.ts`): where to draw, what to open, back, forward, reload.
5. **No server change.** A browser room is a normal room, joined with the camera off.
6. **Layout:** the browser takes the place of the video tiles. The existing `SubtitleBar` sits beside it on a wide window and below it on a narrow one. It is the same component, not a copy.

## Protecting what already works

| Existing feature                                    | Risk                                                                | Handling                                                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Dialogs, menus, full-window tiles                   | The website is always drawn on top of the app page                  | The page hides the website while any of them is open                                            |
| In-app keys (mic, camera, lock, subtitles, answers) | The website has the keyboard, so the app page never sees them       | Main matches the key and sends only the action's name. Other typing is never sent               |
| Call bar that hides when idle                       | Mouse moves over the website never reach the page                   | The bar stays visible and in its own row in browser mode                                        |
| Lock view                                           | Its unlock button floats over the call area                         | The browser's own bar stays on top and leaves room for it                                       |
| Page reload or crash                                | The website would stay on top of the home screen                    | Main closes browser mode when the app page reloads or dies                                      |
| Capture hiding                                      | Sign-in pop-ups are separate windows                                | Pop-ups copy the window's current state before they show, and follow every change               |
| Subtitles stretched to full height                  | They would cover the whole call area, so the website would not show | Opening the browser lowers a tall drawer to half the area; leaving brings the saved height back |
| Calls                                               | Tiles are not shown in browser mode                                 | The call, its sound and subtitles run outside the tiles and are not touched                     |

## Security review (security-auditor, 2026-12-24)

| Finding                                                                   | Result                                                                                                                         |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Ctrl, Shift or middle click could open a link in the app's own session    | Fixed: pop-ups are made in the browser session, and any window that is not is destroyed                                        |
| `window.open` features could turn on `webviewTag`                         | Fixed: forced off, and attaching a webview is blocked                                                                          |
| A pop-up could pretend to be another site or move itself                  | Fixed: the title is always the real host (`Not secure - ` for http); a page cannot move or resize a window                     |
| Pop-ups while the browser is hidden, log flooding, sound from a kept page | Fixed: refused, logged once per opening, muted while closed                                                                    |
| Crash files may hold website data                                         | **Accepted for now:** they stay on this PC (`logs/crashes`), are never uploaded, and "Clear browser data" does not remove them |
| Client certificate requests that name no page                             | **Left as is:** the app's own network requests look the same, so refusing them all could break those                           |

## Addendum 2026-12-25: paste subtitles into ChatGPT

Status: Accepted (user: "Build it", 2026-12-25). Built; not yet tried on the real ChatGPT page.

**User request:** paste generated subtitles into ChatGPT and press its send button, ChatGPT only, with a control like auto-copy.

1. **Control, off by default:** Off, Paste only (the person presses send), Paste and send. In the browser's bar and in Settings > Subtitles after auto copy. The first time, a notice says that subtitles, other people's words included, go to ChatGPT, and that automated use may put the account at risk. Main refuses to turn it on without that yes.
2. **Path:** the subtitle worker's copy of each finished line goes to main (the copy answers already use, now with a second, separate receiver) and from there into the page. The app page and the clipboard are not involved. No copy is made while both features are off.
3. **Which lines:** other people and computer sound. The person's own voice only if they switch it on. Until main knows which microphone is theirs, no microphone line is pasted.
4. **When:** Paste only puts each finished line in the box at once. Paste and send joins lines into one message after 1.5 s of quiet (20 s at most).
5. **Never surprising:** nothing is sent over text already in the message box; lines wait while ChatGPT is answering; a message whose result is unknown is dropped, never repeated.
6. **Only `https://chatgpt.com`**, checked by main and again inside the page. Lines spoken while another page is open are dropped, not kept.
7. **One adapter file** knows ChatGPT's page. It runs in a private script world the website cannot see, gets text as data, and returns only a short status. It never reads answers or the conversation. No sign-in or bot check is ever automated.

**Security review (2026-12-25):** no way found to leave the script, reach another page, or paste without the notice. Fixed: turning pasting off (or subtitles stopping) now also stops a message already handed to the page if send was not pressed yet; no text is handed to a page that is still loading; words typed while the script waits for the send button stop the sending; a file attached without text counts as a draft.

**Known risks:**

- What other people say becomes part of the person's own ChatGPT message, so ChatGPT may act on it as an instruction. Code cannot prevent this; the notice says so, and Paste only lets the person read it first.
- A file that is still uploading may not be noticed as a draft (depends on ChatGPT's page).
- OpenAI limits automated use of its website, and page changes can stop pasting; the app then says so and pauses.

## Addendum 2026-12-25 (2): more room for the website, captions, home page

Status: Accepted (user request, 2026-12-25). Built. Replaces the "Paste only" mode and the subtitles beside the website described above.

**User request:** remove Paste only; let the website fill the window with subtitles on; subtitles like in a film instead of the panel; pinch zoom on websites and video; ChatGPT's sidebar button must work; an address bar that hides itself; an own home page with a search field and ChatGPT, YouTube and Claude.

1. **Captions replace the subtitle panel** in every call by default. A setting brings back the list. AI answers run only with the list, because captions do not show them and they cost the person's own key. The user plans to remove AI answers later; that is not part of this change.
2. **Captions over the website need their own small view.** The website is drawn above the app page, so main shows the same captions in a transparent view on top of it. That view is a page of the app, has no preload and no messages to main, and gets its rows as data only. **Rejected:** writing captions into the website's page (the site could read what people say) and a strip below it (takes the room the user wants).
3. **ChatGPT's sidebar button:** a page can mark an area as "drag the window", and Windows then swallows the clicks. Measured in a probe (the area answered as a title bar). The app switches that style off on every website.
4. **Zoom:** Electron turns pinch zoom off by default; websites now get 100% to 500%. Video tiles have their own zoom in the page.
5. **Full window and full screen:** the website can fill all the room below the title bar. A website's own full screen does the same and also puts the window in full screen. The title bar stays on purpose: it shows that the microphone, camera or sharing is on, and a website cannot pretend to be the whole screen.
6. **Home page** is drawn by the app, not loaded from the internet. No website process runs until an address is opened.
7. **Paste only is removed** (it failed on the real page and is not needed). Send stays, off by default.
8. **The title bar names the website** (its real host, "Not secure" for http) whenever a website is open, and shows a send icon while subtitles go to ChatGPT. The address bar hides itself, so without this a page could draw a false address.

9. **Sending sooner (user request, 2026-12-25):** a finished sentence is sent 0.25 s after its caption, one that stops mid-sentence after 0.9 s. If someone speaks again it waits for the rest, 1.5 s at most (the fixed wait before). The speech engine tells main who starts and stops speaking, never the words. Drawback: a question said in two finished sentences with a pause between them can become two messages.
10. **The question stays at the top (user request, 2026-12-25):** after a send, the page script scrolls the question to the top while the answer grows, and stops when the person scrolls, clicks or types. It looks at the question's position only, never at the answer's text; main gets one status word for the log.

**Security review (security-auditor, 2026-12-25; before points 9 and 10): 1 medium and 6 low findings, all fixed.**

- Medium: nothing named the website while the bar was hidden (point 8).
- Leaving full screen no longer counts as a click for the website; going back in needs a new click. Esc always leaves, and the page never sees that key.
- Opening an address from the home page keeps the old website hidden and muted until the new page is there.
- The send icon in the title bar (point 8).
- The captions view gets no microphone, camera or other permission: only the main window's page can.
- Settings are written one after another, so two changes at once cannot undo each other.
- The captions view is emptied when captions go, and shown again only after the new text is drawn.
- **Not verified:** whether the no-drag style also covers frames inside a page; capture hiding while full screen changes.

## Alternatives considered

- `<webview>`: discouraged by Electron, and needs a weaker setting on the app page.
- A second window: breaks the one-window model (ADR-0006).
- A new room type on the server: not needed (user decision).

## Consequences

- **Wider than SEC-07:** the requirement limits navigation to addresses the user typed. Sign-in and ordinary links need websites to move on their own, so any `http` or `https` address may open, inside the browser session only.
- One more process while open. The spike measured about 108 MB private memory for ChatGPT, but the real app uses more: one reading on 2026-12-25 with ChatGPT signed in and subtitles running in a room: about 363 MB private for the two website processes (328 + 35, matched by start time), 376 MB for the subtitle engine, about 1180 MB for the whole app. The limit is still to be decided (Q-B3).
- Websites are untrusted code in our window, so changes to the guards need a security review.
- **Sign-in:** ChatGPT sign-in works in the app (confirmed by the user, 2026-12-25). In the spike the Google route did not finish. Google may refuse embedded browsers; we do not work around that, and e-mail sign-in is the other way.

## Sources (2026-12-24, Context7)

- https://github.com/electron/electron/blob/main/docs/api/web-contents-view.md
- https://github.com/electron/electron/blob/main/docs/api/view.md
- https://github.com/electron/electron/blob/main/docs/api/web-contents.md
- https://github.com/electron/electron/blob/main/docs/api/session.md

## Addendum 2026-12-25 (3): the list view is gone

The setting that brought back the subtitle list, and AI answers with it, are removed (ADR-0034). Captions are the only view. "Send subtitles to ChatGPT" is now in Settings > ChatGPT & browser.

Security review of points 9 and 10 (2026-12-25, reading only): no way found to inject a script, send to a wrong site or send twice. Fixed after it:

- Turning sending off, or leaving the page, also stops the scrolling that follows a send.
- Words held back for more than a minute by your own draft are forgotten. Words waiting for ChatGPT to finish an answer are kept.
- Words waiting in one conversation are dropped when you open another.

**[decision, yours, 2026-12-25]** The app does not tell other people in the call that subtitles go to ChatGPT ("No, leave it"). The removed AI answers did tell them ("AI answers are on").

## Addendum 2026-12-25 (4): no browser room button, and the address bar

- "Open browser room" is gone from the start screen (your decision): create a room, then press Browser in the call. The camera and the subtitles are no longer switched for you.
- The line left by the hidden address bar looked like a handle for resizing. It is a small arrow now. The browser fills the window and has no size of its own; you resize the window at its edges. Checked by asking Windows at every edge of the running app: all four sides offer resizing in a call, with the browser, and in full window.
- The address bar sometimes stayed open when two reports about the mouse arrived as one. Fixed.
- Captions have a lighter background (55% black, was 70%) with a soft shadow behind the letters; white text on a white page keeps a contrast of 4.7.
- Scroll keys: `Ctrl+Alt+U` (up) and `Ctrl+Alt+D` (down) move the website by 40% of its height. They are global, like the window keys, so they also work from another app and while clicks pass through the window. Main sends the page a mouse wheel event at its middle, so a list inside a page (ChatGPT) scrolls too, and the automatic scroll after an answer stops as it does for a real wheel. They do nothing when no website is on screen. Changeable in Settings > Keyboard shortcuts.
- Captions sit lower by default: 4 px from the bottom (was 12), 98 px over ChatGPT (was 130).
- **Screenshot to ChatGPT** (your request, `Ctrl+Alt+Enter`, global, changeable): one picture of the screen the mouse is on goes into ChatGPT's message box as a pasted file and is sent, together with words already typed there. Only on a key press, only while chatgpt.com is on screen in the browser, never kept or logged. HostBridge's own window is left out of the picture for that moment, also when it is set to be visible in captures (somebody watching a share of it sees it vanish for about a third of a second). JPEG, at most 2048 px on the longer side. Subtitles wait until it is sent. If the person changes the text meanwhile, or the upload or an answer takes longer than a minute, the picture stays in the box and is not sent. The outcome shows as a short note where the captions are. Enter is allowed as a shortcut key only together with Alt.

## Addendum 2026-12-27 (5): one choice for captions, and ChatGPT's other pages

- **[decision, yours]** Whatever gets captions goes to ChatGPT. "Send my own voice too" and the second switch in Settings are gone; the ChatGPT button in the browser's bar is the only switch. What gets captions is one choice: microphone and screen, for you and for others. Older settings are kept (one switch for others becomes both). People who had accepted the notice before are not asked again.
- **The message box was not found when signed out.** chatgpt.com serves another page there (`#mobile-composer-prompt`, chats at `/uc/`, questions marked `data-message-role`). It is known now. If the page changes again, a text box with a Send button is used, never one in a dialog, a search or an old message.
- A page that is still drawing is asked again every second, and the bar says something only after 6 seconds.
- **Cloudflare's human check** is reported as such. Only the person can answer it; the app never tries to.
- Windows of their own: ADR-0039.
