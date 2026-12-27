# ADR-0039: The browser and the subtitles in windows of their own

- **Status:** accepted
- **Date:** 2026-12-26
- **Changes:** ADR-0033 point 1 (one website view inside the main window) and addendum 2 (captions over the website)

## Context

**[original request, yours]** "add a option to detach the browser and subtitle (show directly on window top similarly to caption with bg transparency hidden from screen share with option in setting to show in screen share)".

## Decision

**[decision]**

1. **Two extra windows, made only when used** (`apps/desktop/src/main/floats/`). Both lie on top of every app, are not in the taskbar or Alt+Tab, and remember where they were.
2. **Subtitles:** a transparent window that paints only the captions, with the same page and component as the captions over the website. It is dragged as a whole, grows upwards, hides when nothing is said, and never takes the keyboard. The app page still decides what the captions say; it sends the rows instead of drawing them.
3. **Browser:** the same website view is moved to the other window, so nothing loads again. That window's page draws the same `BrowserPane` under a thin bar with the website's name, lock, put back and close. The call stays in the main window.
4. **See-through browser:** the whole window is made see-through (85% solid at first, 30 to 100%). A website paints its own background, so only its background cannot be made see-through reliably.
5. **Hidden from screen share by default**, set before a window is first shown and again each time it shows. One setting shows both. It is apart from the main window's setting. A screenshot to ChatGPT leaves both out in any case.
6. **They follow the main window** for hide and show (one key hides everything) and click-through. They stay while it is minimized; subtitles then keep running.
7. **Security:** the browser window's page has its own small preload (address, back and forward, place, put back, close), with checked messages that only that page can send. The subtitles page has no preload. Both are sandboxed, get no permissions and cannot leave the app's pages. The website still has no way to the app.
8. **Locking in full window** (same request): locking no longer leaves the browser's full window. The lock button is in the title bar, and Escape first unlocks.

## Alternatives

- One window for both: they are wanted in different places, and the subtitles must not take the keyboard.
- Making the website's own background transparent with CSS: breaks with every site and every change of one.
- Child windows of the main window: Windows hides those when the main window is minimized.

## Consequences and risks

- Each open window is one more process with a page. It is closed when not needed: the subtitles window after a minute without words. Memory not measured yet (M4).
- The transparent sides of the subtitles window take clicks too (Electron cannot let only those through). Click-through frees them.
- If the main window is minimized, the hide key first brings it back; press it again to hide everything.

Sources (Context7, 2026-12-26):

- https://github.com/electron/electron/blob/main/docs/tutorial/custom-window-styles.md
- https://github.com/electron/electron/blob/main/docs/api/view.md
- https://github.com/electron/electron/blob/main/docs/api/web-contents.md

## Addendum 2026-12-27: a button in place, and simpler settings

- **[decision, yours]** The switches for the separate windows left Settings. A small button beside the captions moves them out, and the same place in their window puts them back; the browser already had both.
- The captions pages still have no preload. Their button only changes the page's own hash (`#move-1`), and main acts on that. Nothing else can come from there.
- "Show in screen share" is now one setting for each window, on the page of that thing (Captions, Browser), and shows only while the window is in use. This replaces "One setting shows both".
- **Settings, step by step (progressive disclosure, [recommendation] of Nielsen Norman Group):** what depends on a choice shows only after that choice. Captions: two tiles, and only the chosen one's model or keys below. Choosing cloud without a key asks for the key. Alerts: hidden calls show only with the popup on, and the notice and the check, which work only together, are one switch.

Sources (web search, 2026-12-27): https://www.nngroup.com/articles/progressive-disclosure/ and https://learn.microsoft.com/en-us/windows/apps/design/app-settings/guidelines-for-app-settings

## Addendum 2, 2026-12-27: full window and lock, and one set of window keys

**[decision, yours]**

- **Full window and lock are two things.** Full window: the chosen person, screen or website fills the window, and its controls still come on hover (over a website: the address bar at the top edge, the call buttons at the bottom edge). Lock: no controls and nothing on hover, in any view; it no longer ends a full window. Both: only the view, without the title bar. This replaces point 8.
- **The window keys act on both windows** (main and browser): transparency, moving, hiding and click-through. There is one transparency setting; the browser's own (85%) is gone. This replaces the numbers in point 4. The size key is for the main window only.
- **Hide key while the main window is minimized:** it now hides the browser and the captions, and the next press brings everything back. This replaces the last risk above.
- **The browser window's bar** has a globe in place of the website's name, and shows the same signs as the main title bar (microphone, camera, screen share, hidden or visible in screen share, click-through).
- **Moving keys** may take a window past the edge of the screen. 80 px stay on it, so it can be found.

**[decision, for security]**

- With only the view on screen, a sign stays while the microphone, camera or screen share is on (rule: no hidden capture). Over a website it is a thin row, because the website covers everything below it.
- Escape goes to the website, except while only the website is on screen: then it is the way out, and main gives it to the app page.
- The website's name is now a tooltip in its own window, and with full window and lock together it shows only in the thin row, while something is live. A website could pretend to be another one more easily; look at the globe's tooltip or the address bar before typing a password.
- The app page sends the browser window three facts only (microphone, camera, sharing on or off), checked like all messages.

**Found on the way:** with a screen scale of 125%, Windows rounds the size up on every move, so each key press made the window 2 px wider. The keys now keep the size they gave.

## Addendum 3, 2026-12-27: every window follows the main one

**[decision, yours]** "every window is part of main window and should follow main window behaviour and style".

- **Hidden from screen share:** one choice (Settings > Window & privacy, or its key) for the main window, the browser and the captions. The two "Show in screen share" settings are gone. This replaces point 5 and the second point of the first addendum. Saved values of the old settings are dropped. If the main window was set to be visible, the separate windows now are visible too.
- **Plain panels** applies to the browser's window as well, and is now saved (before, it was forgotten at each start). Captions look the same with and without it, in both places.
- **Always on top:** the browser's window follows it. Captions stay on top, because lying over other apps is what their window is for.
- **Address bar and search box:** flat, without raised buttons, with one focus ring in place of two.

## Addendum 4, 2026-12-27: the window that is clicked comes to the front

- **Fault:** the main window goes back on top 200 ms after it loses the focus, so other apps cannot cover it. It did so too when the click was on the browser's own window, which then went behind it again.
- **[decision]** Both windows count as one app (`src/main/window-stack.ts`): the one used last stays in front, and both go back above other apps in that order. The guard for snipping tools now also works when the browser's window had the focus.
- **[decision, yours]** The browser window's close and put-back buttons are the main window's close and minimize buttons (one component, `WindowButton`). The second one still puts the browser back into HostBridge.

## Addendum 5, 2026-12-27: Plain panels start on

- **[decision, yours]** From the next release Plain panels is on at first, in every window. No released version saved this setting, so everybody gets it once; turning it off is kept.
