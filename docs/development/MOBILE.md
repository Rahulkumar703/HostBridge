# HostBridge mobile: how to build, test and release

Decision and reasons: [ADR-0024](../architecture/decisions/0024-mobile-app.md). Code: `apps/mobile`. Android only for now.

## Everyday checks (no phone needed)
```powershell
pnpm --filter @hostbridge/mobile typecheck
pnpm --filter @hostbridge/mobile test
pnpm --filter @hostbridge/mobile exec expo export --platform android --output-dir ../../.expo-export-test   # proves the JS bundles; delete the folder after
```

## Run on a phone (dev build)
Needs Android Studio (SDK, platform-tools) and a phone with USB debugging, **or** use the release APK from GitHub (below). Expo Go does not work (native WebRTC).
```powershell
cd apps/mobile
pnpm exec expo prebuild --platform android --no-install
pnpm exec expo run:android
```
The `android/` folder is generated and git-ignored. On the phone: install Tailscale, sign in to the same tailnet, open HostBridge, **Add a server** with the PC's Tailscale IP (the API listens on port 8787, started with `pnpm services:up:preprod`).

## One-time: create the signing key (owner only, keep it forever)
Android only installs an update signed with the same key. Make it once, back it up offline, never commit it:
```powershell
keytool -genkeypair -v -keystore hostbridge.jks -alias hostbridge -keyalg RSA -keysize 2048 -validity 10000
[Convert]::ToBase64String([IO.File]::ReadAllBytes("hostbridge.jks")) | Set-Clipboard
```
Add four repository secrets (GitHub > Settings > Secrets and variables > Actions): `HB_KEYSTORE_BASE64` (the clipboard text), `HB_KEYSTORE_PASSWORD`, `HB_KEY_ALIAS` (`hostbridge`), `HB_KEY_PASSWORD`.

## Release a new version
1. Raise `version` in `apps/mobile/package.json` and `app.json` (same number) and `android.versionCode` = major*10000 + minor*100 + patch (a test checks this).
2. Commit, then push a tag: `git tag mobile-v0.1.0` and `git push origin mobile-v0.1.0`.
3. The workflow "Mobile release" builds `HostBridge-<version>.apk` and publishes it as a **pre-release** (so desktop updates never see it). Installed apps find it under Settings > About > Check for updates.
4. First install of any phone is by hand: download the APK from the release and open it (allow "install unknown apps").

## Not built yet (planned, in order)
Foreground service for background calls, push notifications and incoming-call screen, sharing your own screen, app links (`hostbridge://join/<code>`), persistent chat and 1:1 messages (needs an ADR and API changes), iOS, https/wss on the Tailscale name (then turn cleartext off), an app icon.
