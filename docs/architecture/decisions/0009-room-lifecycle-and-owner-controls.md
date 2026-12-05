# ADR-0009: Room lifecycle, owner controls and their limits

Status: Accepted (owner powers via D-09; room code length and expiry approved by you on 2026-12-02; R-08 declined for v1)
Date: 2026-12-02
Requirements / decisions: FR-08, SEC-09, SEC-10, SEC-13, D-08, D-09

## Context
The room owner can remove participants and end the room (D-09). Guests are allowed (D-08). The media server is self-hosted, and LiveKit documents token revocation on removal as a Cloud feature; a removed person can re-join if they still hold a valid token, and connected clients receive refreshed tokens valid for at least 10 minutes.

## Decision
- **Lifecycle:** room created by an account; code 10 characters from a 31-symbol alphabet; expires 24 hours after creation, when ended by the owner, or 2 hours after the last participant leaves. LiveKit room created by the API with a participant limit and an empty timeout.
- **Remove:** API checks owner, records the block (by identity) and an audit event, calls `removeParticipant`. A `participant_joined` webhook re-checks and removes blocked identities again within seconds.
- **End:** API marks the room ended first (no new tokens), then calls `deleteRoom`; the webhook removes anyone who still joins an ended room. Disable automatic LiveKit room creation if the server supports it (to verify).
- **Short tokens:** 15 minutes.
- **Not solved, accepted for v1:** a removed guest requesting a new guest token with the same code. R-08 (owner action "rotate code" or "lock room") was declined for v1 on 2026-12-02. The remedy is ending the room and creating a new one.

## Alternatives considered
- LiveKit Cloud (revocation available): not chosen (D-07).
- Very long-lived tokens: worse for removal.
- No owner controls: you chose to have them.

## Consequences
- Good: owner powers work for the normal case with server-side enforcement.
- Risk: removal and ending are best-effort against a determined guest until R-08 is decided; documented in `SECURITY_ARCHITECTURE.md` section 6.

## Verify later
Webhook delivery and signature verification; `auto_create`; behavior of `deleteRoom` with connected clients.

## Addendum (2026-12-05): lock room (user request)

The owner can lock a room: `POST /rooms/:code/lock` with `{ locked: boolean }` (owner only, same checks as remove and end; audit events `room_lock` and `room_unlock`). It is stored in the database (`rooms.locked`, migration `0001_room_lock_chat_closed.sql`, default false so older rows and servers keep working). While locked, `POST /rooms/:code/token` refuses everyone except the owner with 403 and the error code `room_locked` ("This room is locked by the owner."). People already in the call stay, and someone already in the call can get a fresh token to reconnect; unlocking restores joining. This gives the owner real join control and replaces the declined remedy for risk R-08 (a removed guest rejoining with a new identity): lock the room after everyone has arrived. The 24-hour life and the empty-room grace period are unchanged.
