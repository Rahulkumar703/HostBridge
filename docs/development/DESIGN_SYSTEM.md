# HostBridge design system

_Version 2, written 2026-12-03. Direction from you (decision D-18, replaces D-14): **Google Meet layout, CRED-style dark look with a gold accent.** Tokens and component classes live in `apps/desktop/src/renderer/src/index.css`; change a value there, never in a component._

## 1. Principles

1. **Quiet call screen.** Only what matters during a call stays on screen: video, a floating control bar, the room code (bottom right) and a couple of header icons. Everything else lives in **Settings**.
2. **Controls come and go.** The control bar, room code and "Stop watching" text appear on mouse movement and fade after 3 seconds idle. A **lock** icon in the header stops them reappearing on hover. Keyboard focus always brings them back.
3. **State is on the icon.** Mic, camera and share buttons show on/off by color (gold = on) and a slash (off); there are no separate status chips. Reconnecting is the only status text, shown only when something is wrong.
4. **Video gets the space.** The call screen never scrolls. Video tiles fill the window; a pinned screen share fills the stage and people move to a collapsible sidebar; the full-window button makes one video fill the entire window.
5. **Responsive down to 640 x 420.** No page scrollbars anywhere; at short heights (under 560 px) text is hidden and spacing tightens (`short:` variant).
6. **Never color alone.** Red and amber always come with words.
7. **Accessible.** Real buttons and labels, keyboard operable, visible focus (gold 2 px ring), `role="alert"` for errors, one `role="status"` per view, `aria-pressed` on toggles, dialogs and listboxes with proper roles.

## 2. Tokens

| Token | Value | Use |
|---|---|---|
| `bg` | `#0b0b0d` | App background |
| `surface` / `surface-2` | `#151518` / `#1d1d22` | Cards, raised controls |
| `line` | `#2a2a31` | Borders |
| `fg` | `#f5f1e8` | Text (warm white) |
| `muted` | `#9a9aa5` | Secondary text, labels |
| `accent` / `accent-deep` / `accent-ink` | `#e8c987` / `#c79a4a` / `#1a1307` | Primary action, "on" state, focus ring |
| `danger`, `warn`, `ok` | `#ff5a52`, `#ffb020`, `#5fd39a` | Leave and errors, connection trouble, (ok unused so far) |
| `shadow-raised`, `shadow-inset`, `shadow-glow` | see `index.css` | Raised cards, inset fields, gold glow |
| `radius-card` / `radius-field` | 1.5 rem / 1 rem | Cards, fields (buttons and chips are fully round) |
| Font | Segoe UI Variable Display, then system | No web fonts (the CSP allows none) |

## 3. Component classes (`index.css`)

`card` (raised surface), `field` (inset input), `label`, `eyebrow`, `btn` with `btn-primary` (gold) / `btn-secondary` (raised dark) / `btn-danger`, `ctl-glass` (round icon control, `ctl-glass-on` gold), `pill`, `dot`. Custom variant `short:` for windows under 560 px high.

React components worth knowing: `Dropdown` (the app's own listbox, used for every selection; never a native select), `SettingsDialog`, `SourcePicker`, `CallView`, `VideoTile` / `ShareTile`, `KeyMapping`, `MyRooms`, `useIdle` (idle hiding).

## 4. Screens

- **Join (signed out):** centered column: headline, guest name and room code, a secondary button "Sign in to create rooms".
- **Sign in / sign up:** their own screen with a round **Back** button top left. Different cards: sign in is compact, sign up is wider with a short list of what an account gives you.
- **Signed-in home (ADR-0026):** a Discord-style three-column layout inside the window: a narrow round-icon **rail** (Direct Messages with a gold unread badge, Rooms, Settings), a **conversation sidebar** (one "Find or start a conversation" search box that filters conversations by name and last message and, from 2 characters, adds a People section with server results and a Message icon; list with avatar, name, last-message preview, time, unread badge) and the **conversation pane** (header with voice and video call buttons, messages grouped by sender with date separators, call-invite cards, composer). **Rooms** keeps the old home: gold **Create room** button, room code field and a My rooms button. Below 860 px wide the sidebar and the conversation pane show one at a time (Back button in the header); the rail stays icons only. Room chats (ADR-0028) sit in the same list (stacked member initials, "Join call" button instead of call icons); the Rooms view adds a Recent rooms list (ended rooms greyed with the word "Ended"); call cards show duration or an "In call" timer. Components: `components/messaging/`.
- **Header:** logo left; right side shows (in a call) the call's own buttons, then **one** Settings button (a gear). On the start screen a signed-in person sees their first letter instead; it opens their account.
- **Call:** video grid or pinned share + participants sidebar; floating control bar (mic, camera, share, leave); room code with copy icon bottom right ("Copied" popup); full-window button on every video; "X is sharing their screen / Watch" offer top left.
- **Settings (ADR-0034):** opens on tiles, one per kind of setting; a tile opens one page with Back. A page is made of `SettingsGroup` cards (`components/settings/`): a short title, then rows (`Toggle`, `Dropdown inline`, `SettingsRow`) with a line between them. One setting lives in one place only. What people change during a call is also in **Call options** (sliders button in the call bar), built from the same rows.

## 5. Rules for new UI

- Use the tokens and classes; a new need becomes a token or class in `index.css` first.
- No inline `style` attributes, no external fonts or images (CSP). Icons are inline SVG in `components/Icons.tsx`.
- No page scrollbars; use `[scrollbar-width:none]` on inner scroll areas only when content may exceed a short window.
- A fixed-position element must not have `relative` in its classes (it silently wins and the element stays in the page flow). Do not put an animation on an ancestor of a `fixed` element.
- After a UI change, look at it in the real app at the minimum size (640 x 420) and a normal size.

## 7. Glass layer

- **Tokens** (`index.css`): `--glass-bg`, `--glass-bg-strong`, `--glass-border`, `--glass-highlight`, `--blur-sm` (12px), `--blur-md` (24px), `--shadow-glass`. The body has a static radial-gradient background (no image, no animation) for the glass to blur.
- **Classes:** `glass` (blur sm), `glass-strong` (more opaque, blur md, for dialogs), `field-glass`, `pill-glass`, `ctl-glass`, `btn-secondary-glass`. Old classes (`card`, `field`, `pill`, `btn-*`) are unchanged.
- **Primitives** (`components/ui/`): `GlassPanel`, `Dialog` (title, `nav`, `footer`, Escape, focus trap and return), `Toggle` (role switch, On/Off words), `SegmentedTabs` (tablist, arrow keys), `Toast` (role status).
- **Fallbacks:** `data-glass="off"` on `<html>` (set with `setGlass` in `hooks/useGlass.ts`, in memory, default on), `prefers-reduced-transparency: reduce`, and no `backdrop-filter` support all switch `glass` and `glass-strong` to the solid `surface` colour with no blur.
- **Blur budget:** blur only on chrome (bars, dialogs, panels), never on video tiles; at most 3 blurred layers on screen at once.

## 6. Not decided or not built

A custom title bar, a light theme (not planned), an app icon and installer logo, a hidden-window screen, an always-on-top setting (it is always on, D-19), real-device checks of every screen by you.

## 8. Mobile glass (inspired by Mornye, values recreated, no code copied; LGPL-3.0 project)

Source studied: github.com/mornyeapp/Mornye (Flutter, LGPL-3.0), read 2026-12-19: `lib/theme/*`, `lib/widgets/mornye_chrome.dart`, `mornye_glass_press.dart`, `mornye_motion_glass.dart`, `assets/shaders/mornye_motion_glass.frag`. No code, shader or asset is copied; the look is recreated in React Native (`apps/mobile/src/theme.ts`, `ui.tsx`). Our brand stays: dark base, gold accent. These are recommendations/decisions, not Mornye facts we depend on.

| Aspect | Mornye (read) | Ours |
| --- | --- | --- |
| Blur levels (sigma) | 2, 3, 6, 16 (steps by glass level) | expo-blur intensity 30 / 45 / 65 (`glass.blur`) |
| Tint | dark chrome fill 0.60, navigation 0.36, control fill white-ish 0.10 | tint 0.34 / 0.50 with blur; flat 0.56 / 0.72 without |
| Divider / rim | divider 0.14; glass outline, soft outer shadow black 0.14, blur 8 | divider 0.14, rim 0.26/0.12/0.05/0.04 per edge, shadow 0.35 |
| Radii | control 12, card 12, sheet 32, badge 5 | card 20, field 14, bar 28, sheet 32, bubble 18 |
| Spacing | 4 / 8 / 12 / 16 / 24 | `space` (same) plus one chat gutter of 12 |
| Type | iOS scale: 28/22/20 titles, 15 body, 13 caption, 11 micro | `type` (26/18/16/14/12/11) |
| Press | spring (stiffness 300, bounce 0.25): swell about 2-5 px, lean toward drag, soft white light 0.20 at the pointer | spring swell 1.04 plus white highlight 0.14, native driver; reduce-motion: highlight only |
| Motion | 180 / 220 / 380 ms; springs for spatial motion | `motion` (same durations) |
| Backdrop | glass shader samples blurred backdrop, saturation boost 1.6 | colour glow blobs (gold, blue, violet, amber) in a BlurTargetView, 6 rings each |

Rules: at most about 3 BlurViews on screen; no blur in list rows, bubbles or Modals (translucent fill plus rim instead, the blobs still show through); text contrast at least 4.5:1; 44 dp targets.
Not done: the real GLSL refraction shader. Option: `@shopify/react-native-skia` (runtime shader, new dependency, about 6 MB per ABI, needs approval and a Moto g34 frame check).

## 9. Desktop liquid glass (Mornye-inspired, CSS only)

Decision/recommendation, recreated from the section 8 values; no code copied. `index.css` only, no new dependency, no WebGL.

- **Layers:** `backdrop-filter: blur(16px) saturate(160%)` (`--glass-filter`) only on big chrome (`glass`, `glass-strong`, popovers, title bar). List rows, bubbles, call cards, tiles and controls use translucent fills plus the lit rim and specular ring (no blur), so few layers are blurred at once.
- **Backdrop:** static colour blobs (radial gradients on `body`, gold, teal, violet, blue, one warm). Not animated on purpose: moving a layer under blurred panels would re-blur every frame.
- **Press:** `ctl-glass`, `btn-secondary-glass`, `pill-glass` swell to 1.04 with a spring curve (`--ease-spring`, `--dur-fast` 180 ms) and a soft white light (`--glass-press-light`, 0.20). Other buttons keep the small press-in. Only the element itself changes, never a whole row.
- **Transparency switch:** `html[data-glass='off']` (Settings) or, before the app sets its own choice, `prefers-reduced-transparency: reduce` gives solid surfaces, no `backdrop-filter`, no blobs, no press light. `prefers-reduced-motion` removes all transitions and animations.
- Not verified visually; check in the real app at 640 x 420 and normal size.

**Chat marks (ADR-0036, ADR-0037):** online is a filled gold dot, offline a ring. Your messages: one tick sent, two delivered, two golden ones on a dark chip (`tick-read`) read; always with the word as label. Message text uses `Markdown` with `chat` (`md-chat`: dark ink on your gold bubble, gold accents on others). Every message box is `MessageInput`, which shows the same formatting while writing.
