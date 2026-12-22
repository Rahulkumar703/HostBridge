# ADR-0024: Mobile app (Expo, React Native, Android first)

Status: Accepted (user request 2026-12-19: "create a mobile app ... choose the best architecture and framework"); first version built
Date: 2026-12-19
Relates to: ADR-0003 (LiveKit), ADR-0015 (in-call chat), ADR-0017 (desktop auto-update), ADR-0023 (server tiles)
Statement kinds: (decision) = chosen, (recommendation) = advice, (fact) = checked.

## Context
About 100 users want the same rooms on a phone: voice and video calls and chat, the desktop look (dark, gold, glass), a choice of server that works over Tailscale, and updates from GitHub like the desktop. The API only issues tokens; media goes to LiveKit (ADR-0003), so a mobile app is another client of the same API and LiveKit.

## Decision
- (decision) **Expo SDK 58 (React Native 0.88.2, React 19.3.0, TypeScript), custom dev build, not Expo Go.** WebRTC is native code, so Expo Go cannot run it. Android first; iOS later.
- (decision) **LiveKit through `livekit-client` + `@livekit/react-native` + `@livekit/react-native-webrtc`** with the LiveKit and WebRTC Expo config plugins. Calls use `Room` directly with a small hook (`src/lib/useCall.ts`), video through `VideoTrack`.
- (decision) **Reuse `packages/shared`** (Zod schemas for auth, rooms, tokens, chat, room codes, server addresses). It only imports `zod`, and Metro compiles its TypeScript directly. Verified: `expo export --platform android` bundled 998 modules into a Hermes bundle under pnpm's isolated install.
- (decision) **App structure:** `apps/mobile` in the monorepo. Plain state machine instead of a navigation library (fewer dependencies for 6 screens): servers, sign in, home, call (with chat panel), settings. Tokens stay in `expo-secure-store` (Android Keystore).
- (decision) **Server choice:** tiles like ADR-0023 (add by address, health check, remove, up to 10, no built-in server: the phone has no build-time address). One address gives the API (`http://host:8787`); the LiveKit address comes from the token response.
- (decision) **Cleartext http/ws allowed** (`usesCleartextTraffic`), because Tailscale servers use plain http/ws on 100.x addresses and Android blocks cleartext by default. Android cannot allow an IP range, only the whole app. Media is encrypted by WebRTC and Tailscale encrypts the tunnel. (recommendation) Later: https/wss on the Tailscale MagicDNS name, then turn cleartext off.
- (decision) **Chat in v1 = the in-call chat of ADR-0015** (same `hb.chat.v1` topic, same receive rules, nothing stored) shown WhatsApp-style (my bubbles right in gold glass, others left in dark glass, times, system lines). A real WhatsApp-style chat with history and 1:1 messages is **not** in v1: it needs database storage and API endpoints and contradicts "nothing about a call is stored". It needs its own decision and ADR.
- (decision) **Updates from GitHub Releases (Android sideload).** The app reads the project's GitHub releases list, picks the newest tag `mobile-v<version>` with an asset `HostBridge-<version>.apk` whose link is on this repository's `releases/download/<tag>/` path, downloads it, checks the size, and opens Android's installer. The user allows "install unknown apps" once. Mobile releases are **pre-releases** so the desktop updater (normal releases only) never sees them, and tags differ (`mobile-v...` vs `v...`).
- (decision) **Signed with the project's own key,** made once and kept in GitHub secrets (`HB_KEYSTORE_BASE64`, `HB_KEYSTORE_PASSWORD`, `HB_KEY_ALIAS`, `HB_KEY_PASSWORD`). Android installs an update only if the signing key matches, which gives the mobile updater the publisher check that the unsigned desktop updater lacks (ADR-0017, Q-11). **If the key is lost, everyone must uninstall and reinstall.** Releases are built by `.github/workflows/mobile-release.yml` on a tag push; arm64-v8a only.
- (decision, replaced in 0.3.0, see the update at the end) **Glass without a blur library:** translucent fills, a gradient sheen, a lit border and a drop shadow (Android blur is costly and unreliable). Same colour tokens as the desktop (`src/theme.ts`).

## Alternatives considered
- Flutter: no TypeScript or Zod reuse, a second ecosystem to keep.
- Capacitor or a PWA: weak background audio and WebRTC behaviour, no way to install updates.
- Bare React Native: same runtime as Expo with more manual native setup.
- expo-router / React Navigation: unneeded for six screens; can be added when screens grow.
- Play Store: restricts `REQUEST_INSTALL_PACKAGES` and needs a developer account; sideloading fits <100 users.

## Consequences
- (fact) New dependencies (all exact-pinned): expo 58.1.2, react-native 0.88.2, react 19.3.0, livekit-client, `@livekit/react-native`, `@livekit/react-native-webrtc`, the two config plugins, and the Expo modules secure-store, file-system, intent-launcher, application, linear-gradient, keep-awake, dev-client, build-properties, status-bar, plus `react-native-safe-area-context`.
- Expo 58.1.2 was chosen (11 days old) over 58.1.4 (3 days) to keep the 7-day rule; SDK 59 is newer than that rule allows.
- Calls are not yet tested on a real phone or against a real server (no Android SDK or device on this PC); see docs/development/MOBILE.md.
- The Tailscale app must be on, on the phone; Android allows one VPN at a time.
- Android may stop the app in the background; a foreground service and push notifications are later work.

## Verify later
A real call phone to desktop over Tailscale (audio, video, chat, rotate camera, speaker/earpiece); a real update from one APK to the next; behaviour in the background and on lock; battery and data use; old Android versions.

## Update 0.3.0 (2026-12-19): glass with expo-blur
- (decision) The first version had no blur library. After a phone test the UI looked too basic, so `expo-blur` 58.0.7 (exact) was added: `BlurView` over a `BlurTargetView` backdrop, `blurMethod="dimezisBlurViewSdk31Plus"` (blur only on Android 12+, translucent fill on older). Source: https://docs.expo.dev/versions/latest/sdk/blur-view/ (read 2026-12-19). Blur is limited to the tab bar, headers, cards and composers; list rows do not blur. Not measured on a real phone yet.
