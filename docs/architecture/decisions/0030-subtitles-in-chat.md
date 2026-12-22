# ADR-0030: Subtitles sent into the room chat

- Status: Proposed (implemented on branch feat/desktop-messaging)
- Builds on: ADR-0025 (stored messages), ADR-0028 (room group chats), ADR-0015 (live chat)

## Context

The desktop app generates live transcript lines (subtitle window). The user wants to send them into the group chat of the room where the call happened, shown in the chat like in the subtitle window (speaker and lines). The chat may not exist yet.

## Decision

1. **New message kind `subtitle`** with a structured card `{lines: [{speaker<=40, source 'microphone'|'screen'|null, text<=500, atMs}], startedAt (ISO), title?<=60}`, at most 40 lines and 8000 characters of speaker plus text. Zod: `subtitleLineSchema`, `subtitleCardSchema`, `sendRoomSubtitlesRequestSchema` in `packages/shared/src/messaging.ts`. `DmMessage.subtitle` is optional and null for other kinds, so old payloads parse.
2. **Storage:** a new nullable `jsonb` column `dm_messages.subtitle` (migration `0004`, additive; the `kind` and `shape` CHECK constraints are widened). `body` holds the preview text "Subtitles (N lines)", so conversation lists, search and unread logic keep working with no change. Rejected: JSON inside `body` (breaks the 2000 character body check, previews and plain-text search).
3. **Endpoint** `POST /m/rooms/:code/subtitles {clientId, card}` returns the same `{conversationId, message, stored}` as `/m/rooms/:code/messages`. Same auth (account only; guests have no account token and get 401), blocked/removed rule (403), owner closed-chat rule (403 except the owner), `inCallChatTarget` routing (origin 1:1 or room chat), lazy creation of the room chat, and idempotency by `clientId` (same card gives 200, a different card 409). Rate rule `ROOM_SUBTITLES` 6 per minute per account. Body limit 64 KiB.
4. **After the call:** allowed while the room is open (its own 24 h window) for an account that has a non-removed `room_participants` row, because subtitles are often sent after leaving. Not allowed for strangers (403).
5. **Retention:** like other messages. A room chat goes when the room closes; a direct conversation follows DM retention.
6. **Live copy for guests and everyone connected.** Guests cannot send (account only) but can receive. The sender app publishes the card as a LiveKit data packet on topic `hb.subtitlecard.v1` (`encodeSubtitlePacket(card, cid)`, `decodeSubtitlePacket(bytes)`, max 15 KiB, Zod validated, dropped before decoding when too large) AND posts the stored copy through the API. `cid` is the `clientId`, so `mergeLiveAndStored` dedupes. Guests only ever see the live copy; nothing is stored for them. The sender comes from LiveKit, never from the packet. The owner's closed-chat rule applies on the receive side exactly like chat messages: while the chat is closed, receivers drop live subtitle packets from non-owners (desktop and mobile apply it).

## Privacy

Transcripts of other speakers are stored in plaintext in the chat (like all messages, ADR-0025) only when a participant explicitly sends them. Nothing is sent automatically.

## Consequences

- Clients on old versions ignore unknown kinds poorly: they show kind `subtitle` as text with the preview ("Subtitles (N lines)").
- Migration `0004_certain_hellion.sql` must run before this API version starts.

## Amendment 2026-12-21: sender code path removed

The "Send to chat" button, `SendSubtitlesDialog`, `SendToChat`, `SubtitleSenderContext`, `subtitleSender` and `linesFromLive` / `linesFromHistory` were removed from the desktop app. The desktop no longer sends `subtitle` cards or the live `hb.subtitlecard.v1` packet. Saved subtitles are shared as ordinary text messages (Q:/A: lines, up to 500 characters, at most 4 messages, ADR-0015 limits) from the chat Attach popup and from Settings > My rooms. Receiving and showing `subtitle` cards (desktop, mobile) and the API endpoint are unchanged. [decision]
