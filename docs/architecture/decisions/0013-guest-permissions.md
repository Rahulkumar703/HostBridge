# ADR-0013: Guests have the same call permissions as signed-in users

Status: Accepted (decided by you, 2026-12-05)
Date: 2026-12-05
Requirements / decisions: D-08, D-09, ADR-0005, ADR-0008

## Context
Guests join a room without an account (D-08). The 2026-12-05 audit noted that guests receive the screen-share grants and asked for a recorded decision.

## Decision
A guest can do everything a signed-in user can in a call: microphone, camera, screen share and screen-share audio. Room owners can still remove a guest or end the room (D-09). The limit of 3 simultaneous sharers applies to everyone.

## Alternatives considered
Guests with microphone and camera only (the audit's suggestion). Rejected by you.

## Consequences
Anyone with a room code can share their screen. The code is the only gate, so keep codes private; the owner's remove button is the control. Guest removal stays best-effort because a guest can rejoin with a new identity (accepted risk R-08).

## Verify later
Reconsider if the app is opened beyond a small trusted group.
