# ADR-0015: In-call chat over the LiveKit data channel

Status: Accepted (requested by you, 2026-12-05)
Date: 2026-12-05
Requirements / decisions: ADR-0003, ADR-0008, ADR-0013

## Context
People in a call want to send short text messages. The API must stay a token issuer (media and call data never pass through the API host), and nothing about a call is stored (no call content in the database).

## Decision
- Transport: the LiveKit data channel. Each message is sent with `localParticipant.publishData(bytes, { reliable: true, topic: 'hb.chat.v1' })` and received through `RoomEvent.DataReceived`. The API is unchanged except the grant.
- Grants: `canPublishData: true` in the room token (`routes/rooms.ts`) and in the permission update (`livekit-gateway.ts`), which replaces the whole permission and so must not remove it. Guests have the same grant (ADR-0013).
- Message format: a JSON object `{ v: 1, text }` checked with a strict Zod schema in `packages/shared/src/chat.ts`. There is no name field: the sender is always the identity and name LiveKit reports for the packet, so a sender cannot impersonate someone else.
- Receive rules: drop if no participant is given, if the topic is unknown, or if the payload is over 2048 bytes (checked before decoding). Text is trimmed, 1 to 500 characters, control and bidirectional-override characters removed. At most 5 messages per sender per 5 seconds; the rest are dropped and only a count is logged, never content. At most 200 items are kept, in memory only, cleared on join and on leave. People who join later see no history.
- Meeting clock: the earliest join time among people present, never moving later once known.

## Alternatives considered
- Chat through the API (WebSocket or polling): rejected, it would put call content through the API host and need storage.
- A third-party chat service: rejected, new infrastructure and cost.

## Consequences
Any participant can publish data at any rate; the limit is enforced only by receivers (the app drops the excess) and no server-side data rate limit is verified. A modified client could flood others' network, but not their screen. Messages are text only, rendered as plain text (no HTML, no links followed automatically). Nothing is kept after the call.

## Verify later
Check whether LiveKit offers a server-side data rate limit; reconsider if the user base grows beyond a small trusted group.

## Addendum (2026-12-05): meeting start line and wall-clock times

Requested by you. Decisions:
- Everyone sees a first line "Meeting started by <name> at <time>", also people who join later and also after the starter left. No other history is replayed.
- The API webhook (`participant_joined`, `routes/webhook.ts`, `meeting-start.ts`) writes LiveKit room metadata `{ startedBy, startedAt }` once, when the room has no metadata yet and the person is the only one present. The name and time come from the signed webhook, never from a client message. It runs under a Postgres advisory lock per room, like the share limit, and an existing value is never replaced. Cost: one `listRooms` and at most one `updateRoomMetadata` per first join; the API still carries no call content.
- Clients read `room.metadata` on connect and on `RoomMetadataChanged`, validate it with a strict Zod schema (`meetingMetadataSchema` in `packages/shared`, name 1 to 64 characters, cleaned like chat text), and show one `started` item at the top, never duplicated. Without valid metadata they fall back to the earliest present person (name and join time, never moving later); with none known there is no line.
- The header timer starts at `startedAt` when known (so it no longer resets when the first person leaves).
- Times in the chat are real clock times in India Standard Time (`formatClockIST`, `Asia/Kolkata`), stored as epoch milliseconds (`at`). The elapsed `m:ss` format remains only for the header timer.
- Residual risk: a race of two simultaneous first joins can leave metadata unset (clients then use the fallback); any participant with room-admin rights could change metadata, but tokens do not grant `roomAdmin`.

## Addendum (2026-12-05): owner can close the chat (user request)

- `POST /rooms/:code/chat` with `{ closed: boolean }` (owner only; audit events `room_chat_close` and `room_chat_open`) is stored in the database (`rooms.chat_closed`, same migration as the lock). While closed, tokens for everyone but the owner have `canPublishData: false` (the owner always true), and the API immediately updates the permission of the non-owners already in the live room (`setDataPublishPermission`, which keeps their share sources). Reopening reverses all of it. Guests are non-owners (ADR-0013 otherwise unchanged).
- The permission update used for the share limit (`setScreenSharePermission`) now reads the person's current permission and keeps their data permission, so a share change can never switch chat back on for someone the owner silenced.
- Room metadata gains optional `chatClosed` and `ownerIdentity` (`user:<uuid>`, written by the API from the database). The schema stays strict, and `startedBy` and `startedAt` still go together. All writers of the metadata (meeting start, chat closed or open) merge into the existing text under one Postgres advisory lock per room, so none overwrites another. LiveKit drops the metadata when a room empties and closes, so the meeting-start writer also restores `chatClosed` and the owner from the database.
- Clients show the flag (`ChatSnapshot.chatClosed`), add a "chat closed" or "chat opened" line when it changes after it was first known (not on first connect), and turn a send by a non-owner into a failed item. Defence in depth: receivers drop packets from anyone but the owner while the chat is closed. The owner is recognised by `ownerIdentity` in the metadata (only the API can write it, tokens carry no room-admin rights); if it is missing, nobody counts as the owner and every packet is dropped while closed.
- `GET /rooms/:code/participants` also returns `{ locked, chatClosed }`.

## Addendum (2026-12-06): subtitle notice shares the chat data channel

- The subtitle notice (data-channel topic `hb.subtitles.v1`, see ADR-0016) travels on the same LiveKit data channel as chat. It therefore needs the same `canPublishData` permission: when the owner closes chat, non-owners cannot publish it, and receivers drop it from anyone but the owner while the chat is closed (the same rule as chat packets).
