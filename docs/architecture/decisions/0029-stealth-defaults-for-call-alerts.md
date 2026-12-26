# ADR-0029: Stealth defaults for call alerts

- Status: Accepted by the user 2026-12-19; amended 2026-12-21 (incoming-call popup now ON by default, see the end)
- Amends: SEC-04 (permissions), ADR-0026 (desktop direct messages: incoming call popup and polling)

## Context

HostBridge is meant to run unobtrusively (`requirement.md`, hide and show by shortcut). The desktop messaging work added things that make the app visible or active while hidden: an Incoming call popup, a 3 s call check while the window is shown, a 15 s check while it is hidden, and a Web Notification. The user asked (2026-12-19): notifications and anything else that breaks stealth must be off by default in Settings.

## Decision

1. Settings > Window > Alerts has three switches, **all off by default (original decision 2026-12-19; since 2026-12-21 the popup switch is on, see the amendment)**, saved in `window-settings.json` (key `alertPrefs`, per device like the other window settings):
   - **Incoming call popup**: the in-app dialog or banner, and the 3 s check for calls while the window is shown.
   - **Desktop notifications** (needs the popup switch): a Windows notice when a call arrives while the window is hidden.
   - **Check for calls while hidden** (needs the popup switch): one small request every 15 s while hidden.
2. A switch that is off means the code does nothing: no dialog, no `Notification` object, no timer. With everything off the message list refreshes every 10 s while shown, never while hidden, and every 30 s during a call (unchanged). Changes apply at once.
3. **Permission change (narrow).** Main's permission handlers still deny everything except `media` and `display-capture`, plus `notifications`, and only for the app's own origin, and only while the notifications switch is on (the main process holds that setting; it is read on every request). Turning the switch off denies again at once. Every other permission stays denied.
4. The notification says only "<caller name> is calling". No message text, no body, no sound.
5. The renderer reaches main through two validated channels (`alerts:get`, `alerts:set`, via `handle()`: sender check, boolean-only payload; dependent switches are forced off when the popup switch is off).

## Alternatives rejected

- **System tray balloon:** needs a `Tray`, which the Electron rules forbid (visible, hard to hide).
- **No notifications at all:** simplest, but a hidden app would never signal a call; the user wants it as an opt-in.
- **Always allow `notifications`:** would make the app able to show notices without consent.

## Consequences

- [Original 2026-12-19, changed by the amendment] A fresh install is silent: a call is only seen after opening the window (the call card in the chat still shows it).
- With the hidden check on, the app uses a little network and CPU while hidden (about one tiny request per 15 s); measure before enabling by default (NFR-01).
- The preload bridge and `HostBridgeApi` in `packages/shared` still need the two methods (`getAlertPrefs`, `setAlertPrefs`) for the page to reach the channels; until then the switches work for the current run only and notifications stay denied.
- Other behaviours checked: no taskbar flash, no overlay badge and no tray exist; the unread count is shown only inside the open window.

## Amendment 2026-12-21: incoming-call popup is on by default

- **Decision (user request):** `popup` now defaults to ON. "Desktop notifications" and "Check for calls while hidden" stay OFF, so the body above ("all off by default", "a fresh install is silent") now holds for those two only.
- **Why:** with the popup off by default, a call only showed as a card inside the opened chat. The user wants the full-window caller screen on every screen of the app.
- **Saved choices:** only a person who never saved gets the new default. A saved `alertPrefs` object keeps its values (a saved `popup: false` stays off). Defaults live in `packages/shared` (`DEFAULT_ALERT_PREFS`).
- **Consequences:** while the window is shown, calls are checked every 3 s (ring interval); hidden windows still poll only when "Check for calls while hidden" is on. The overlay is drawn into `document.body` above every dialog. The caller screen is avatar-only: caller video is not built (it would need a view-only token from the API and a connect without publishing, and joining would mark the call answered). While in a call it shows "You are in a call": the room host may "Add to this call" (the join link is sent as a chat text), others can only Decline. Decline while busy sends a short chat text, because the API has no busy or declined call state (an API change would be needed for a real signal).

## Amendment 2026-12-25: app sounds

"App sounds" (`alertPrefs.sounds`, off by default) plays ringing for calls and the connection beeps (ADR-0035). The desktop notification itself still has no sound.
