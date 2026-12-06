# ADR-0012: The low-profile window, and the limits that go with it

Status: **Accepted 2026-12-05** (you answered: capture exclusion stays on by default so the window is excluded from screen share, and you kept your Task Manager picture; decisions D-35, D-23 to D-30)
Date: 2026-12-04
Requirements / decisions: FR-04, FR-06, FR-07, FR-09, FR-10, FR-11, PRIV-05, threat T13, D-02, D-03, D-04, D-06, D-19, D-22, D-23, D-24, D-25. Follows the independent security review of 2026-12-04 (finding 1). Builds on ADR-0006.

Marks used below, as the documentation rules ask: **[O]** original requirement, **[D]** decision you made, **[R]** my recommendation.

## Context

HostBridge is meant to run quietly [O]: started from the Start Menu, hidden and shown with a key, no tray [O, D-06]. Since ADR-0006 the app has gained more low-profile behavior, each time at your request. Taken one at a time each is small. Taken together they make the app easy to miss for someone sitting at the PC. That is the exact worry the original threat list names (T13, "misuse of hide features") and that PRIV-05 answers: capture exclusion is a privacy feature, not a way to evade proctoring, monitoring or anti-cheat, and there is never hidden background capture.

A reviewer (an independent security pass) pointed out that this set had never been written down as one decision, and that one part of it, the picture used as the program's icon in Task Manager, needs a closer look. This ADR writes the set down, fixes the limits, and lists what still needs your answer.

## What the app does today (all [D], at your request)

| Behavior | Since | What it means for someone at the PC |
|---|---|---|
| No taskbar button, no tray (`skipTaskbar`, no `Tray`) | ADR-0006, D-06 | The app is not in the taskbar or the tray |
| Window is a Windows tool window (`type: 'toolbar'`) | D-23 | Never in Alt+Tab; Task Manager may list it under background processes |
| One key hides and shows the window; remappable | D-03 | The window can vanish and return by key |
| Hide from screen capture, **on by default**, with a visible switch and a status pill | D-04 | Screen shares and recordings of the desktop do not show the window |
| Always on top | D-19 | The window stays above other windows while visible |
| Window transparency, 30% to 100%, with keys | D-22, D-25 | The window can be made see-through, never invisible |
| Own title bar, frameless | D-24 | Looks like a normal window but is drawn by the app |
| Name labels and pin buttons hidden when the view is locked | D-25 | Only changes what the call screen shows to its own user |
| Task Manager picture on `HostBridge.exe` and on the Start Menu shortcut, a plain window glyph; the app picture on the installer and inside the app only | 2026-12-04, shortcut changed 2026-12-05 (D-30) | In Task Manager and the Start Menu the program looks like a generic application |
| Click-through window, off by default and always off at start; on from Settings or the key `Ctrl+Alt+T`; pill in the title bar while on | 2026-12-05 (D-29) | Clicks pass to the windows behind; the window cannot be clicked while it is on, so the key and a second start are the way out |

## Decision

### 1. What stays: the behavior above [D]
All rows in the table stay. They serve the original goal of an unobtrusive app and each can be switched off or reached again by the user.

### 2. Limits the app never crosses [D, written down now; click-through added 2026-12-05]
1. **No hidden capture.** Camera, microphone and screen capture start only from an explicit action in the app, and screen capture only from a choice in the app's own picker, used once (SEC-04, PRIV-05).
2. **Honest identity.** The program file, the process, the window title and the installer are all named **HostBridge**. No renaming to look like another program, no fake publisher or version text.
3. **No copying of system or other people's artwork.** The program icon must not copy an icon of Windows or of another product, and must not be made to look like a system component. (See "What I need from you", item 1.)
4. **No hiding from the operating system.** The process stays visible in Task Manager's process lists and in `tasklist`. No process tricks, no driver, no hooks to hide it.
5. **No persistence without consent.** No auto-start, no scheduled task, no service. The only registry entry is the optional `hostbridge://` link, removed on uninstall.
6. **Always recoverable (FR-10).** The window can be hidden only while the hide/show key works. After sleep or screen unlock the keys are registered again, and if the hide/show key cannot come back while the window is hidden, the window is shown. A minimized or hidden window also comes back through the Start Menu icon (the second start restores it).
7. **Click-through always has a way out.** It is never saved, it can be turned on only while its key is registered and the window is visible, it is turned off by the key, by starting the app again, and when the key is lost after sleep.
8. **Never invisible.** Opacity cannot go below 30% (checked in the IPC schema, in the key step and when loading saved settings).
9. **State is visible while the window is visible (FR-11).** Microphone, camera and share state show with a stop control each. The "hidden from capture" state shows as a pill in the header and in Settings, and the switch is one click away.
10. **Plain wording to the user.** Settings and About say what the capture setting does and what it is not for (PRIV-05).

### 3. What I need from you (the approval part)
1. **The icon on `HostBridge.exe` (what Task Manager shows): DECIDED by you on 2026-12-04, option (a).** You chose to keep the Task Manager picture you supplied (`assets/hostbridge_taskmanager_icon.png`) and asked that I create no other icon for the app. I tried option (c) (a neutral glyph of our own, my recommendation) in an uncommitted build, then reverted it at your request; no drawn glyph is in the repository. The only icon files are conversions of the two pictures you gave me. **Recorded concern, for the project owner:** the supplied picture closely resembles the generic application icon Windows itself uses. If it is Microsoft's artwork, it is not ours to redistribute, and it can make the program look like a system component (limit 3). You are responsible for confirming you may use it; **revisit this before any public release or sharing of the installer.** The program stays named HostBridge everywhere, so limit 2 holds either way.
2. **Capture exclusion on by default (D-04): CONFIRMED by you on 2026-12-05.** Reconfirm that it stays on by default for everyone, with the visible pill and the switch. **[R]** keep it on; it is the product's privacy feature.
3. **Your sign-off on the table and limits above: GIVEN 2026-12-05.** as the written position of the project.

## Alternatives considered
- **Brand icon on the exe** (option b): simplest and most transparent; gives up the plain look in Task Manager. Not chosen.
- **A new neutral glyph of our own** (option c, my recommendation): tried and reverted at your request. Not chosen.
- **No tool window** (normal window type): the app would appear in Alt+Tab. Rejected by you (D-23).
- **A small indicator or tray icon while hidden:** considered and dropped (D-01, D-02, D-06). Windows' own microphone, camera and screen-capture indicators remain the signal while hidden.
- **Capture exclusion off by default:** my earlier recommendation; you chose on (D-04).

## Consequences
- Good: quiet, low-profile app as required [O]; every low-profile feature has a user-visible switch or a way back; the limits are written once and testable.
- Bad: someone at the PC cannot easily see that a call app is running. The only signals are Windows' own camera, microphone and capture indicators and the process list. That risk is accepted by the product decisions above and limited by limits 1 to 9.
- Risks: a crafted setup could use these features against another person's interests. Mitigation: no hidden capture, honest naming, state shown to the user, PRIV-05 wording. We cannot control how people use the app; we can only avoid making misuse easier than the original requirement already did.
- Docs and UI text must keep saying what the features are for. Any new low-profile feature needs a row in this ADR.

## Verify later
- Task Manager on a real PC after the tool-window change: does the app appear under Apps or under Background processes, and what name and icon does it show (your earlier screenshot was from before the tool-window change).
- That Windows shows its own microphone, camera and screen-capture indicators while the window is hidden (D-02 relies on it). Not yet checked on real hardware.
- Capture exclusion with real third-party capture tools (AC-03, Q-18).
- A minimized or hidden window coming back on a real desktop, multi-monitor included.
- After uninstall nothing is left: no registry key, no shortcut, no running process.

## Addendum 2026-12-06: key on/off switches and a capture-visibility key

Requirements: F4 (hide from capture, toggleable), F6 (user-configurable global keys), F7. Decisions: D-04 (capture exclusion is on by default; unchanged), D-21, D-29. This is a **recommendation implemented on request**, not a new product decision.

- **Per-mapping switch (decision, requested):** every key mapping has an on/off switch, saved in `window-settings.json` as `keyEnabled`. Missing entries (older files) use the defaults: all existing mappings on, the new one off. An off global mapping is unregistered, so it cannot conflict. Switching one on registers it; if another app owns the key it stays off and the answer is `ok: false, reason: 'unavailable'`. In-app mappings (mic, camera, lock) are only stored; the page must honour them.
- **Safety:** switching click-through off also turns click-through off. Switching the hide/show key off shows the window if it is hidden (FR-10). While hide/show is off, `reregister` reports "not registered", so recovery shows the window.
- **New key `toggleCaptureVisibility`, default `Control+Alt+H`, default off (recommendation):** flips the existing capture exclusion (`setContentProtection`) for the main window only. The choice is saved (`captureHidden`), applied before the window is first shown, and applied again on every `show`. The state is `captureHidden` in the window state; the UI must show it (the existing Hidden/Visible pill). Nothing is disguised: it only changes whether other apps can capture HostBridge's own window.
- **Default kept at "hidden from capture" (D-04).** The request said "default visible"; that conflicts with D-04 confirmed on 2026-12-05, so the default was not changed. Flip `DEFAULT_SETTINGS.contentProtection` in `packages/shared/src/constants.ts` if you decide otherwise.
- **Windows behaviour (Electron docs, checked 2026-12-06, https://www.electronjs.org/docs/latest/api/browser-window):** uses `SetWindowDisplayAffinity` with `WDA_EXCLUDEFROMCAPTURE`. Windows 10 version 2004 and later remove the window from capture; older versions show a black window. It takes effect at the next desktop composition, so a capture started right away may still include the window. Remote Desktop clients still show the window.
