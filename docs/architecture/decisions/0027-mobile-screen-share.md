# ADR-0027: Mobile screen share

Status: accepted (decision). Date: 2026-12-19. Sources: LiveKit RN README and react-native-webrtc AndroidInstallation.md (Context7), and the installed 150.2.0 sources.

## Context
The phone should share its screen into calls (desktop allows ROOM_MAX_SHARERS = 3, ADR-0008).

## Decision
- `useCall` exposes `sharing`, `startShare({audio})` ('started' | 'cancelled' | 'refused' | 'error') and `stopShare()`. It calls `setScreenShareEnabled(true, options)` (detail hint, 1280x720, 15 fps).
- Whole screen or one app is chosen by the Android system MediaProjection dialog (Android 14+: "A single app" or "Entire screen"); `createConfigForDefaultDisplay` is left off so both are offered. The app has no own picker.
- Foreground service: `@livekit/react-native-expo-plugin` sets `enableMediaProjectionService`; the library manifest declares `MediaProjectionService` (type mediaProjection) and merges at build. `app.json` adds `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_MEDIA_PROJECTION`.
- Sound: not captured. The Android `getDisplayMedia` in react-native-webrtc 150.2.0 returns a video track only; there is no AudioPlaybackCaptureConfiguration code. There is no sound option in the UI (`SCREEN_SOUND_SUPPORTED = false`). The Share button starts the system capture dialog directly (no in-app popup).
- Cancel is not an error. The track ending (notification Stop, lock, revoked projection), leaving, or the call ending all clean up and set `sharing` false. The third-sharer limit is checked from remote share publications.

## Needed for sound (not done)
A native module (or a patch to react-native-webrtc) using `AudioPlaybackCaptureConfiguration` on the MediaProjection (Android 10+, RECORD_AUDIO, apps may opt out of capture), feeding an audio source published as ScreenShareAudio. This is a new native dependency; needs approval.

## Consequences
Shares are silent. Unverified on device.
