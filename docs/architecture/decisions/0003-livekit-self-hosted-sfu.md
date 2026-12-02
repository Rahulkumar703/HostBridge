# ADR-0003: LiveKit, self-hosted, as the media server

Status: Accepted (self-hosting via D-07; LiveKit confirmed by you in Phase E on 2026-12-02; the M1 prototype can still disprove it)
Date: 2026-12-02
Requirements / decisions: FR-01 to FR-03, NFR-01 to NFR-04, SEC-14, D-07, D-11

## Context
Up to 8 people per room (limit 10) and 3 simultaneous sharers. Media must use an SFU and never pass through the API host. You chose to self-host.

## Decision
Use **LiveKit server** (pinned v1.13.11) on a VM you control, with its embedded TURN. Clients use `livekit-client` and the API uses `livekit-server-sdk`.

## Alternatives considered
- **mediasoup:** library, not a server; signaling, rooms, auth and the subscription policy would be our own code to write and secure. More control, much more work.
- **LiveKit Cloud:** least effort, but you chose self-hosting (D-07).
- **Peer-to-peer mesh:** upload and CPU grow with each participant; no per-share viewing control. Rejected for 8 people and 3 shares.

## Consequences
- Good: simulcast, dynacast, adaptive stream, signaling and TURN included; matches the requirement's feature list.
- Cost and risk: you run a VM, domain, TLS certificates, ports and updates. **Token revocation is a Cloud-only feature**, which weakens owner removal (ADR-0009).
- Bandwidth: estimate about 29 Mbps typical and 92 Mbps worst case outbound for a full room (`TECHNOLOGY_SELECTION.md` section 5); measure in M4.

## Verify later
M1 prototype: real call, 3 shares, client and server versions, FEC, `auto_create`. Free VM provider and its limits.
