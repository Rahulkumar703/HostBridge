---
paths:
  - '**/realtime/**'
  - '**/livekit/**'
  - '**/*livekit*'
---

# Realtime and media rules

Design: `docs/architecture/REALTIME_ARCHITECTURE.md`, ADR-0003, ADR-0008. Check LiveKit docs (Context7) for the installed `livekit-client` / `livekit-server-sdk` versions before using an option; the architecture lists what is still unverified.

- **Audio first:** video degrades before audio. Never request exclusive microphone access. Audio stays on DTX and RED.
- **Room options:** `adaptiveStream` and `dynacast` on; camera default 720p with simulcast.
- **Screen shares:** connect with `autoSubscribe: false`; subscribe to a share only when the viewer picks it; default one viewed share, at most two; screens publish at 5 to 15 fps with the "detail" hint.
- **Cleanup is mandatory:** on leave, failed join, device change and reconnect, stop every local track, detach every element and remove listeners. Nothing may keep the camera, mic or capture running.
- **Reconnect:** rely on the client's own reconnect; when it gives up, request a new token with exponential backoff and a hard retry limit; no loops.
- **Devices:** handle unplug and default-device changes live; never crash on a missing device.
- **Hidden window:** stop attaching video while hidden, keep audio.
- **Tokens:** only from the API; never create tokens or hold the LiveKit secret in the desktop app.
- **Tests:** claims about audio priority, reconnect and budgets need a throttled-network or measured test, not an assumption.
