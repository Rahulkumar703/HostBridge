# Slow and unreliable network checks

_Written 2026-12-06. Covers requirement §5.2 and §6 (NFR-02, NFR-03, FR-12). Status: automated part done; the real-link part is a manual check you run before wider beta._

## What is automated

`apps/desktop/e2e-call/slow-network.spec.ts` (opt-in: `HOSTBRIDGE_SLOW=1`, needs `pnpm services:up`). It slows only the app's own HTTP and signaling traffic with Chromium network emulation:

- A joiner with 800 ms added latency and about 400 kbit/s still joins within 45 s (2026-12-06: passed, 8.4 s).
- Alice loses the network three times (4 s each) and the call ends up working, with audio flowing again (2026-12-06: passed, 35.9 s).

**Limit:** Chromium's emulation does not shape WebRTC media (UDP). These tests do not show call quality on a poor link.

## Manual check on a real poor link (not yet done)

Use two PCs over Tailscale (preprod setup). On one PC, shape traffic with a Windows tool such as Clumsy (a packet-delay and drop tool; install is your choice, nothing is added to this repo).

| Step | Setting | Expected |
|---|---|---|
| 1 | 1:1 audio and video call, no shaping | Baseline: clear audio, video 720p |
| 2 | Limit to about 500 kbit/s | Video quality drops, audio stays clear (NFR-03) |
| 3 | Add 300 ms delay and 5% loss | Audio understandable; no crash; no frozen UI |
| 4 | Drop 100% for 20 s, then restore | "Connection lost. Reconnecting…" then the call recovers without rejoining |
| 5 | Drop 100% for 2 minutes, then restore | The call either recovers or ends with a clear message, never hangs |
| 6 | Turn Wi-Fi off and on on one PC | Same as step 4 |

Record the result (date, hardware, tool, numbers) in `docs/performance/`.
