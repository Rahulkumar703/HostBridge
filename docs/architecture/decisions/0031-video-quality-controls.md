# ADR-0031: Video quality controls (desktop)

Status: accepted (decision, 2026-12-20). Shared presets: `packages/shared/src/video-quality.ts`.

## Context
People want to choose how sharp their camera and screen share are, and what they receive from
others, without more CPU or bandwidth than the budgets in `.claude/rules/performance.md` allow.

## Decision
- Publisher: Quality sheet in the call bar (camera auto/low/medium/high, screen share) plus saved
  defaults in Settings, "Video quality" (localStorage `hostbridge.videoQuality`).
  Camera changes restart the camera track (live). Screen share changes try `applyConstraints` and
  `RTCRtpSender.setParameters` on the running share; if the browser refuses, the sheet says it applies
  on the next share.
- Screen share default stays "Standard" (1080p, 15 fps, 1.5 Mbps, today's behaviour). The shared
  presets (720p30, 1080p30, 1080p60) are opt-in. This adds a desktop-only `standard` choice because
  the shared default (1080p30) would raise CPU.
- Screen share now publishes with simulcast (full layer plus one half-size layer); dynacast stops
  encoding a layer nobody receives.
- Viewer: global default and per-tile override call `RemoteTrackPublication.setVideoQuality`
  (livekit-client 2.25.0). With adaptive stream the SDK takes the smaller of the chosen layer and
  the tile size, so the choice is a cap; `auto` is no cap (high). Hidden tiles and sidebar
  thumbnails request low; the large, pinned or full-window tile gets the choice.
- Stats chip (resolution@fps) on tiles, read from one shared 2 s timer that runs only while a tile
  is shown; a hidden window has no listeners and no timer.

## Alternatives
Quality only in Settings (no live control); `setVideoDimensions` for viewers (clears the quality cap).

## Consequences
One extra simulcast encode while someone receives the low screen layer. Live screen changes are
unverified on real hardware. Receiver fps is shown only when the browser reports it.
