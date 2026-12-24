# ADR-0017: Auto-update from GitHub Releases

Status: Accepted (built 2026-12-06; first real update not yet tried)
Date: 2026-12-06
Requirements / decisions: F11, FR-22, NFR-08, Q-10 (timing: now), Q-11 (signing: still open)

## Context
Testers need new versions without a manual reinstall (original requirement F11: `electron-updater` with GitHub Releases). The repository `Rahulkumar703/HostBridge` is public, so the installed app needs no token.

## Decision (you chose: check, then ask; electron-updater 6.8.12 approved 2026-12-06)
- `electron-updater` 6.8.12, exact pin, in `apps/desktop` dependencies. The feed (GitHub provider, owner and repo) is written into the installer by electron-builder (`publish` in `electron-builder.yml`). The page never supplies an address or file.
- Behaviour: first check 30 s after the window is up, then every 6 h. A found version is only shown. Download starts when the user clicks. After download the user can click Restart and update (disabled during a call), and it also installs when the app is next closed (`autoInstallOnAppQuit`). No pre-releases, no downgrades.
- Only an installed (packaged) preprod or prod app updates. Dev runs, `dev` builds and test launches with their own profile folder never check.
- Channel per environment: preprod builds read `preprod.yml`, prod builds `latest.yml`, so a preprod app never updates into a build that points at other servers (the API and LiveKit addresses are baked in at build time).
- Every failure becomes a short `error` status in Settings > About and a line in the log. Nothing is thrown into the app (NFR-08).
- Builds use `--publish never`; releases are made by hand.

## Alternatives considered
Silent auto-download (rejected by you); a hand-made GitHub API updater (more code and risk); one shared channel (a preprod app could receive a prod build).

## Consequences
- **Not signed (Q-11 open).** electron-updater then cannot check the publisher; it only checks the SHA-512 in `latest.yml` served from the same GitHub release over HTTPS. Anyone who controls the GitHub account or release can ship code to every tester. Signing remains the fix. electron-builder 27 makes unsigned updates an explicit opt-out; stay on 26 or add signing before upgrading.
- The newest GitHub release must contain the channel file. If a prod release is the newest, preprod apps see "no update information" (not a crash). Make preprod releases while preprod is in use.
- First install of this version must be done by hand; only later versions can update themselves.

## How to release (by hand, needs your approval each time)
1. Raise the version in `apps/desktop/package.json`; run `pnpm --filter @hostbridge/desktop pack:win:preprod` (or `:prod`).
2. On GitHub create a release tagged `v<version>` and upload from the output folder: `HostBridge Setup <version>.exe`, its `.blockmap`, and `preprod.yml` (or `latest.yml`).
3. Publish it (not draft, not pre-release). Installed apps find it at their next check.

## Verify later
A real update from one installed version to the next on a clean PC; behaviour with no network; the restart during and after a call.

## Amendment (2026-12-24): signed releases (ADR-0032, Q-11 answered)

Q-11 is decided: installers are signed for free by SignPath Foundation and built by the GitHub
Actions workflow `desktop-release.yml`, not on this PC. Builds made by that workflow carry
`publisherName: SignPath Foundation` in `app-update.yml`, so they install only updates signed by it
(this closes the risk above). Signing changes the installer, so `scripts/update-files.mjs` rewrites
the channel file and `.blockmap` afterwards. Builds up to 1.7.2 have no publisher name and accept
the first signed update. Once a signed release is out, do not publish unsigned builds
(`pnpm release:<mode>`): signed apps would refuse them.

