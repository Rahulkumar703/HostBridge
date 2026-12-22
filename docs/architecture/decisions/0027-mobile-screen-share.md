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

## Call layout and quality (mobile)

Decision (2026-12): the phone call screen uses one stage tile (pinned tile, else newest remote share) plus a strip of the other tiles; with no stage it shows a grid and a floating self view. Pure rules live in `apps/mobile/src/lib/callLayout.ts` and `callQuality.ts` (unit tested).

- Receiving: strip tiles request LOW, the stage uses the saved viewing quality (or a per-tile override), tiles that are hidden (strip collapsed, chat open) are paused with `RemoteTrackPublication.setEnabled(false)`. `auto` asks for HIGH and lets adaptive stream trim it.
- Sending: simulcast on, dynacast on, share simulcast layers 360p (and 720p for 1080p shares). Camera quality change restarts the camera (livekit-client 2.25 has no live publishing-options setter); share quality applies to the next share (a restart would show the Android picker again).
- My own share is not previewed on the phone (saves CPU).
- Not verified on a device (Moto g34): frame rate, battery, rotation behaviour. No rotation lock (would need a new dependency).

## Amendment 2026-12-20: "A single app" capture on Android 14

Evidence (installed @livekit/react-native-webrtc 150.2.0, `android/.../ScreenCaptureController.java`, `GetUserMediaImpl.java`): the native side ignores JS width/height/frameRate for screen capture. The capturer is sized from `DisplayMetrics` times `resolutionScale` (`GetUserMediaImpl.createScreenTrack`, line ~478) at a fixed 30 fps, and its only `MediaProjection.Callback` is `onStop`; `onCapturedContentResize` and `onCapturedContentVisibilityChanged` are not handled. With "A single app" the system emits frames only while that app is on screen and changing, so viewers see black or a frozen frame while the phone shows "sharing". Our JS constraints are not the cause.

Change: the phone polls `framesSent` of its share every 3 s and shows "Sharing one app: viewers only see it while that app is on screen. Open the app you are sharing." when it stops growing. No frames are faked.

Proposal (needs approval, not applied): a pnpm patch of the library, or an Expo config plugin, to register `onCapturedContentResize` (resize the VirtualDisplay to the captured app size) and `onCapturedContentVisibilityChanged`. Not verified on a device yet.
