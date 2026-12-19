# ADR-0029: Stealth defaults for call alerts

- Status: Accepted by the user 2026-12-19
- Amends: SEC-04 (permissions), ADR-0026 (desktop direct messages: incoming call popup and polling)

## Context

HostBridge is meant to run unobtrusively (`requirement.md`, hide and show by shortcut). The desktop messaging work added things that make the app visible or active while hidden: an Incoming call popup, a 3 s call check while the window is shown, a 15 s check while it is hidden, and a Web Notification. The user asked (2026-12-19): notifications and anything else that breaks stealth must be off by default in Settings.

## Decision

1. Settings > Window > Alerts has three switches, **all off by default**, saved in `window-settings.json` (key `alertPrefs`, per device like the other window settings):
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

- A fresh install is silent: a call is only seen after opening the window (the call card in the chat still shows it).
- With the hidden check on, the app uses a little network and CPU while hidden (about one tiny request per 15 s); measure before enabling by default (NFR-01).
- The preload bridge and `HostBridgeApi` in `packages/shared` still need the two methods (`getAlertPrefs`, `setAlertPrefs`) for the page to reach the channels; until then the switches work for the current run only and notifications stay denied.
- Other behaviours checked: no taskbar flash, no overlay badge and no tray exist; the unread count is shown only inside the open window.
