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

## Addendum (2026-12-24): owner joins move the end time (user request, approved 2026-12-24)

**Context.** A room ended 24 hours after it was created, even when its owner was still using it every day; the owner then had to make a new room and send a new code.

**Decision.** Each time the **owner** connects to an open room (the LiveKit `participant_joined` webhook with identity `user:<ownerId>`, not just asking for a token), the room lives 24 hours from that join, and never more than **7 days** after its creation (`ROOM_MAX_LIFETIME_SECONDS` in `packages/shared/src/rooms.ts`). Guests' joins do not move it. Formula (`apps/api/src/room-expiry.ts`, `expiryAfterJoin`): `expiresAt = min(max(expiresAt, max(createdAt, ownerLastJoinedAt) + 24 h), createdAt + 7 days)`, where an owner join first sets `ownerLastJoinedAt = now`. Any join still undoes the 2-hour empty-room shortening, now back to the owner's last join + 24 hours (before, back to creation + 24 hours). The end time never moves earlier on a join. The update runs in a transaction with the room row locked, so a guest joining at the same moment cannot write an older end time over the owner's. Ended and expired rooms stay closed.

**Unchanged.** An empty room still ends 2 hours after the last person leaves; ending a room by hand; the daily limit (counted by creation time). Rooms made for chat calls follow the same rule.

**Storage.** New nullable column `rooms.owner_last_joined_at` (migration `0006_room_owner_last_joined.sql`); null means the owner has not joined, and creation time is used.

**Alternatives.** Extend when the owner asks for a token (simpler, but a token that is never used would keep the room alive); no cap (a room could live for ever while the owner keeps joining; the code is a long-lived secret); a fixed 24 hours (the old rule).

**Consequences.** A room in use keeps counting toward the 3 open rooms per account until it ends or expires, so a busy owner may need to end rooms by hand. The room code stays valid for up to 7 days. The apps read the end time from `GET /rooms` as before: desktop My rooms reads it again when the window gets focus and 3 seconds after joining a room; the phone's Home screen reads it again when the app comes back to the foreground and whenever the screen opens (after a call).
