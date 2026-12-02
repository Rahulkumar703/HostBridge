# HostBridge design system

_Written 2026-12-02. Direction from you (decision D-14): **minimal, rounded, black and white, CRED-like.** The look is a quiet dark app where white is the action color and shape (large rounded corners, pills) does the work that color usually does. Tokens live in `apps/desktop/src/renderer/src/index.css`; change a value there, never in a component._

## 1. Principles

1. **Calm and sparse.** One main action per screen. Generous space. No decoration, no gradients, no shadows, no illustrations in v1.
2. **Black and white only.** Near-black surfaces, white text and white primary buttons. Two exceptions, each always paired with text or a shape, never color alone: **red** for danger (Leave, errors) and **amber** for connection trouble.
3. **Rounded everywhere.** Cards and video tiles use the large card radius, inputs a medium one, buttons and chips are full pills.
4. **State is shown twice.** On/off and sending/not sending use both a shape change (filled pill or dot vs outline or ring) and words. This also serves the visibility requirement for mic, camera and share (FR-11).
5. **The window is private by default.** Capture exclusion is on (D-04), so the design never relies on the window being visible to others.
6. **Accessible first.** Contrast, keyboard, visible focus, reduced motion (section 5).

## 2. Tokens

| Token | Value | Use |
|---|---|---|
| `bg` | `#000000` | App background (also the Electron window background, so there is no flash) |
| `surface` | `#0c0c0c` | Cards, tiles, pills |
| `surface-2` | `#171717` | Hover on outlined buttons, avatar circle |
| `line` | `#2a2a2a` | Borders (1 px) |
| `fg` | `#ffffff` | Text, primary buttons, focus ring |
| `muted` | `#a3a3a3` | Secondary text, labels, "off" state |
| `danger` | `#ff453a` | Leave, error cards (border and tint) |
| `warn` | `#ffb020` | Reconnecting chip |
| `radius-card` | 1.75 rem | Cards, video tiles, error cards |
| `radius-field` | 1 rem | Text fields |
| Pill | fully round | Buttons, chips, captions |
| Font | Segoe UI Variable Text, then system | No web fonts: the CSP allows none and none are needed |

Contrast (white on black 21:1; `muted` on black about 8.7:1; black on white buttons 21:1) passes WCAG AA for all text sizes. Red and amber are used on dark surfaces with text, and re-checked if their values change.

## 3. Components (classes in `index.css`)

| Class | Look | Use |
|---|---|---|
| `card` | 1 px line border, `surface`, big radius | Forms, tiles, panels |
| `field` | Black field, line border, becomes white-bordered on focus | Text inputs |
| `btn` + `btn-primary` | White pill, black text | The main action; an "on" toggle |
| `btn` + `btn-secondary` | Outlined pill, white text | Secondary action; an "off" toggle |
| `btn` + `btn-danger` | Red pill, black text | Leave, destructive actions |
| `pill` | Small bordered chip | Room code, connection status, mic/camera state |
| `dot` | 8 px circle | Filled (sending) or ring (off) next to a state word |

Rules of thumb: buttons are never smaller than 40 px tall; at most one `btn-primary` per view area; a toggle shows its state in its label ("Turn camera off") and in `aria-pressed`.

## 4. Layout

Single centered column, `max-w-3xl`, 24 px side padding. Join screen: wordmark, large title, one card. Call screen: room code and status chips on top, a two-column grid of video tiles (one column when narrow), centered controls, then the state chips. App information (version, platform, capture exclusion) sits at the bottom in small muted text.

## 5. Accessibility

- Keep every control reachable and operable by keyboard; the global focus ring is a 2 px white outline with 3 px offset and must not be removed.
- Respect `prefers-reduced-motion`: transitions and animations are disabled by the base layer.
- Errors use `role="alert"`, status uses `role="status"` (one per view), video tiles have `aria-label`, toggles use `aria-pressed`.
- Never color alone: red and amber always come with words.
- Text sizes: body 16 px or larger, small captions not below 14 px.

## 6. Not decided yet

A custom title bar (the window uses the standard Windows frame today), a light theme (not planned), icons (none; words are clearer for now), app icon and logo, and the exact look of the hidden-window and settings screens (M3). These follow the same principles when they arrive.
