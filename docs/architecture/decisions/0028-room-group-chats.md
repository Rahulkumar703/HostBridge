# ADR-0028: Room group chats, saved rooms and call outcomes

- Status: Accepted by the user, 2026-12-19
- Amends: ADR-0015 (in-call chat), ADR-0025 (stored direct messages; group chats were deferred)

## Context

Users want Teams-like behaviour: rooms joined by code are remembered, in-call text survives the call for account users, and call cards in chats show whether a call was answered and how long it lasted.

## Decision

1. Joining a room by code saves it for the signed-in user (recent rooms). Ended rooms show greyed out and cannot be reopened (no code revival).
2. A group chat of all account participants exists per room. It is created lazily, only when an in-call message is sent while a call is in progress, and is removed when the room closes. Late joiners see messages only from when they joined (`visible_from_id`). Guest messages are live-only and never stored.
3. A call started from a 1:1 conversation: in-call messages of the two original members go to that 1:1. Once a third account user joins, everyone's messages go to a room group chat (created at the first message after that) and the 1:1 stops receiving this call's messages. A call joined by code with no origin conversation always uses the room group chat. The rule is `inCallChatTarget` in `packages/shared/src/messaging-room.ts`.
4. A call is "answered" when 2 or more distinct identities were connected at the same time. Duration runs from answer to end. The server computes this from room participant rows and LiveKit webhooks, with fallbacks (for example the ring timeout and room close), because LiveKit webhooks are not guaranteed to arrive. States: ringing, ongoing, ended, missed (`callCardState`).
5. Storage is plaintext (as in ADR-0025).
6. Packets: chat topic gains a v2 packet `{v:2, text, cid}`; the `cid` matches the stored message's `clientId` so clients dedupe live and stored copies.

## Effects on earlier ADRs

- ADR-0015 said nothing about a call is stored. Now: in-call text from account users is stored until the room closes; text of a call started from a 1:1 stays in that 1:1 history under DM retention.
- ADR-0025 deferred group chats; room chats are the first group chats (members max 8).
- The privacy notice wording must be updated.

## Alternatives rejected

- API-only send path (no LiveKit data packet): slower, and guests could not chat live.
- Separate room-chat tables: duplicate logic; room chats reuse the conversation and message tables.
- Storing guest messages on the guest's behalf: guests have no account, so no consent or deletion path.

## Consequences

- Mixed app versions: a v2 packet needs both apps updated together (v1 readers drop it). `decodeChatPacket` reads v1 and v2.
- Old payloads still parse: `call` is optional on messages, `kind` defaults to `direct`.

## Not verified

- Behaviour when LiveKit webhooks are late or missing (fallbacks designed, not tested).
- Real-device behaviour of both apps with a mix of versions.

## Amendment (2026-12-20): one room per chat, per-call cards

- Decision: a call from a 1:1 chat reuses the chat's newest open room even when empty (not ended, not locked, more than 5 minutes left; `findReusableRoom`). Each call still adds a new `call_invite` card. Expired, ended or locked rooms get a new room.
- Rooms with `origin_conversation_id` do not count toward the open-room or per-day limits and are never refused by them. Manual rooms still count.
- Per-call state without a migration: the room row holds only the newest call (reset on each new call: `answered_at` and `call_ended_at` cleared, `call_rev` bumped). Earlier cards of the same room are computed from participant rows clipped to their window (own invite time up to the next invite), `computeWindowOutcome` in `call-outcome.ts`.
- Error codes of POST /rooms (403, additive): `too_many_open`, `too_many_today`; `room_locked` for tokens.
- Not verified: window outcomes for calls with participant rows lost by webhook gaps; real LiveKit.
