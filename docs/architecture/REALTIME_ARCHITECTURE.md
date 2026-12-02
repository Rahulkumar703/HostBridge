# HostBridge: Realtime Architecture

_Written 2026-12-02 (Phase D). **PROPOSED design, nothing is implemented.** Based on LiveKit (self-hosted, D-07; software choice confirmed in Phase E). LiveKit behavior below was checked against its current official docs unless marked "verify"; the M1 prototype must confirm the marked items._

## 1. Topology

```mermaid
flowchart LR
  A1[App A] --- LK
  A2[App B] --- LK
  A3[App C] --- LK
  subgraph VM[Self-hosted VM]
    LK[LiveKit SFU]
    T[Embedded TURN and STUN]
  end
  LK --- T
  API[HostBridge API] -- create room, remove, end --> LK
  LK -- webhooks --> API
```

- **SFU, not peer-to-peer.** Each client sends one copy of its media to the server, which forwards it. This keeps client CPU and upload low for rooms of 3 to 8 people, and it is what lets viewers pick which share to watch.
- **One LiveKit room per HostBridge room.** Signaling is LiveKit's (WebSocket over TLS); no separate signaling service.
- Ports and TLS requirements for the VM are in `TECHNOLOGY_SELECTION.md` section 5. TURN over TLS on 443 needs its own domain and certificate for users behind strict firewalls (Q-16).

## 2. Identity and tokens

- **Identity:** `user:<uuid>` for accounts, `guest:<random>` for guests (D-08). The display name goes in the participant name.
- **Token (issued by the API with `livekit-server-sdk`):** room-scoped (`roomJoin` for that room only), `canSubscribe: true`, `canPublish: true`, **`canPublishSources` limited to microphone, camera and screen share**, `canPublishData: false` (no data channel needed in v1). No admin grants for clients; owner actions go through the API.
- **Lifetime: 15 minutes** (proposal; the requirement example was 1 hour). LiveKit's SDK default is 6 hours, so we always set `ttl` explicitly. The token is only checked when joining or reconnecting; a connected session continues after it expires. The server also sends refreshed tokens to connected clients so they can reconnect after a drop (documented: valid for at least 10 minutes).
- **Self-hosted caveat:** the documented token revocation on removal is a **LiveKit Cloud feature**. Removal on a self-hosted server is therefore weaker; see `SECURITY_ARCHITECTURE.md` section 6 and ADR-0009.

## 3. Audio (FR-01, NFR-03)

- **Opus**, published with **DTX on** (silence sends almost nothing, NFR-02) and **RED on** (redundant audio data). LiveKit's client documents both as options; DTX and RED default to on in the SDKs. The requirement says "FEC": Chromium's Opus normally offers in-band FEC. **Verify in M1** using `chrome://webrtc-internals` that FEC is active; if not, set it explicitly.
- Audio capture uses the standard shared-mode path (FR-05). Echo cancellation and noise suppression stay at their defaults (voice use).
- Audio is subscribed automatically for everyone in the room and is never paused by the app's own video optimizations.

## 4. Video (FR-02)

- Camera default **720p maximum** (`videoCaptureDefaults`), **simulcast on** (several quality layers per camera).
- Room options: **`adaptiveStream: true`** (viewers only receive the layer size they actually render; hidden or off-screen video is paused) and **`dynacast: true`** (the sender stops sending layers nobody is watching). Both are documented in LiveKit's client SDK.
- Camera tiles in a grid are small, so viewers normally receive the lowest or middle layer. A larger "speaker" view asks for a bigger layer.
- When the window is hidden, the renderer stops attaching video elements (`window:visibilityChanged`, `ELECTRON_ARCHITECTURE.md` section 4). Audio continues.

## 5. Bandwidth adaptation and "audio first" (NFR-03)

Planned behavior, in the order video degrades:

1. LiveKit lowers the simulcast layer a viewer receives as the viewer's bandwidth drops.
2. Dynacast stops unneeded upstream layers.
3. If the network is still poor, the app **turns off incoming video for non-focused participants**, then the camera, before the audio.
4. Audio stays on: DTX plus RED keep it small and resilient.

LiveKit documents adaptive behavior for video; **it does not state that audio is always protected over video**, so this guarantee is **tested, not assumed**: a throttled-network test (AC-15) must show audio staying intact while video drops. If the test fails, the app applies step 3 itself (disable video) based on connection quality events.

## 6. Multiple simultaneous screen shares (FR-03, D-11)

- **A share is a published track of one participant.** "Three sharers" means three participants each publishing one screen track. LiveKit's client SDK treats screen share as a source separate from the camera.
- **Publishing:** capture through the picker flow in `ELECTRON_ARCHITECTURE.md` section 8. Screen settings from the requirement: **5 to 15 fps**, content hint **"detail"**, about **1.5 Mbps maximum**, simulcast on. Exact option names are checked against the SDK in M2.
- **Viewing:** connect with **`autoSubscribe: false`**, then subscribe to audio and cameras as needed and to a **screen share only when the viewer chooses it** (`publication.setSubscribed(true)`; documented pattern). Each viewer decides which share to watch and can switch.
- **Cap on shares viewed at once:** default **1**, up to **2**, so decoding stays within budget (NFR-01). The budget for 2 to 3 viewed shares is not defined by the requirement (Q-17); the cap is a recommendation until measured in M4.
- **Cleanup:** unsubscribing detaches and stops rendering; the sender's dynacast stops unwatched layers. When a share ends, its UI tile and decoder are released.
- **Source lifetime:** when the shared window closes or the user stops, the track ends; the app removes the share from the room list.

### Server-side limit of 3 sharers (verified 2026-12-03)

**Verified** against the local LiveKit server (v1.13.11, `livekit-server-sdk` 2.20.1, `livekit-client` 2.25.0) with four real clients publishing a screen-share track, in a throwaway test run in an Electron window (not kept in the repo):

- `updateParticipant` with `canPublishSources` lacking `SCREEN_SHARE`: the server **unpublished the running share at once** (the sharer's client got `localTrackUnpublished` and a permissions-changed event), the other three shares were untouched, and a new publish attempt failed with "insufficient permissions".
- Giving the permission back with `updateParticipant` let the same person publish again.
- `mutePublishedTrack` only mutes (the track stays published and the client may unmute), so it is **not** used.

**Implemented (decision):** the signed webhook handler (`apps/api/src/routes/webhook.ts`, `screen-share-limit.ts`) reacts to `track_published` and `track_unpublished` with source screen share, and to `participant_left`. It reads the real state with `listParticipants` (no counter), then: revokes the newest sharer if there are more than 3; while 3 shares run, also revokes the permission of everyone else (closes the race of two people starting together); when a slot is free, gives the permission back to everyone who lacks it. Each blocked share writes an audit event `screen_share_blocked`. Because the permission is part of the live participant state, it resets when someone reconnects with a fresh token (new session); the next webhook corrects it.

Not verified: behavior under many simultaneous publishes (the fake-server tests cover the logic, not timing), and the delay between the publish and the webhook (a fourth share is visible for a moment before it is removed).

## 7. Network interruption and recovery (FR-12, FR-14)

| Situation | Behavior |
|---|---|
| Short network drop | The LiveKit client reconnects by itself (`Reconnecting`, then `Reconnected` events). The UI shows "Reconnecting"; media resumes without user action. |
| Longer drop, `Disconnected` | The app requests a new token from the API, with exponential backoff and a hard retry limit; then rejoins the same room. After the limit: clear message and a manual "Rejoin" button. |
| Windows sleep and resume | Main forwards `suspend` and `resume`. After resume the app checks the connection; if it is gone, run the rejoin flow above, otherwise clean up and show the call as ended. |
| Room ended or you were removed | The API refuses new tokens; the app shows why and returns to the join screen. No retry loop. |
| API unreachable while connected | The call continues (media does not depend on the API). Only token refresh and owner actions fail. |

## 8. Devices (FR-13, FR-05)

- Listen for `devicechange` and the LiveKit device events. If the active mic, camera or speaker disappears, switch to the default device (`switchActiveDevice`) or show a clear message; never crash.
- Remember the last used devices in settings; validate them on start.
- Never request exclusive mic access. Test with another app using the mic at the same time (AC-04).
- **Cleanup rule:** leaving a call, a failed join or a crash recovery must end every local track and stop all capture (camera LED off, no leftover capture). Tested as AC-17.

## 9. Efficiency measures tied to the budgets (NFR-01 to NFR-04)

| Measure | Effect |
|---|---|
| `adaptiveStream`, `dynacast`, simulcast | Lower decode work and upload |
| Subscribe only to visible video; screens on demand | Fewer decoders |
| Pause video render and decode when hidden | Idle CPU stays under 1% in a hidden audio call (target) |
| No polling; one window; lazy-load later features | Memory and CPU budgets |
| Hardware video acceleration left on | Lower CPU |

Budgets are measured, not assumed: `app.getAppMetrics()`, `chrome://webrtc-internals`, Task Manager; the M4 pass and the 2-hour soak test decide.

## 10. Test plan (maps to `ACCEPTANCE_CRITERIA.md`)

| Scenario | Layer | Criteria |
|---|---|---|
| Two clients, three clients, eight clients in one room | integration (local LiveKit), manual across networks | AC-01 |
| Two and three simultaneous sharers; viewer switches share | integration, manual | AC-02 |
| Camera and mic permission denied, then granted | E2E | AC-18 |
| Device unplug and switch | manual | AC-13 |
| Network cut and restore | integration with network throttle, manual | AC-12, AC-15 |
| Sleep and resume | manual | AC-14 |
| Multiple monitors | manual | AC-02 |
| Cleanup after leave | E2E, manual | AC-17 |
| High CPU and memory conditions, 2-hour soak | performance | AC-06 |

Realtime tests use a local LiveKit server in CI where possible; real network conditions are manual.

## 11. Failure modes

| Failure | Handling |
|---|---|
| LiveKit server down | Clear error, retry with backoff and limit; calls in progress end |
| TURN or ports blocked | TURN over TLS on 443 (if enabled); otherwise a clear "network blocks calls" message |
| Token expired or refused | Request a new one once; stop if refused |
| Too many participants | API refuses the join (limit 8, design limit 10) before issuing a token |
| Shared window disappears | Track ends; UI updates |
| Capture permission denied | Message; nothing is captured |

## 12. Verification status after M1 (2026-12-02)

Verified by the automated two-app test (`apps/desktop/e2e-call`, real API and real LiveKit v1.13.11 in Docker, synthetic camera and microphone, `livekit-client` 2.25.0):

- Audio and video flow both ways: remote video has real dimensions, audio bytes and decoded video frames keep increasing.
- **Media runs over UDP** through Docker Desktop on Windows (selected candidate pair is UDP).
- **Opus with in-band FEC (`useinbandfec=1`) and RED are negotiated** (seen in the SDP of the peer connections).
- `livekit-client` 2.25.0 works with server v1.13.11.
- `getUserMedia`, WebSocket and HTTP to the local server work from the `app://hostbridge` origin under the CSP (no CSP violations logged).
- Leaving a call leaves no live local track; turning the camera off stops its track.
- LiveKit's config has a `room:` section with `auto_create`, `empty_timeout`, `departure_timeout` and `max_participants` (read from its sample config); **whether `auto_create: false` blocks re-creation by an old token is still to be tested in M2.**

Not yet verified: a real camera and microphone on this PC (manual), three or more participants, screen share, behavior across networks, TURN. First resource numbers: `docs/performance/2026-12-02-m1-first-measurements.md`.

## 13. To verify in the M2 prototypes

- Exact screen-share publish options (fps, content hint, bitrate, simulcast layers) in `livekit-client` 2.25.0.
- `autoSubscribe: false` with manual subscription for shares, including late joiners.
- LiveKit server option to disable automatic room creation (`auto_create`) so a deleted room cannot be recreated by a leftover token: the key exists (M1); the behavior is **not verified**; see ADR-0009.
