# ADR-0036: Online status and message ticks in chat

- **Status:** accepted
- **Date:** 2026-12-25

## Context

**[original request, yours]** "add an option to see if others are online or not in chat section". The server did not keep this (ADR-0025 left it out).

## Decision

**[decision]**

1. A running app already asks the server for messages (`GET /m/sync`): every 3 to 10 seconds while its window is shown, every 30 seconds in a call. Somebody who asked within the last 75 seconds is "online". No new requests, connections or timers in the app.
2. The server keeps these times in memory only. Nothing about when somebody was online is stored or logged; after a server restart it fills up again within 30 seconds.
3. The answer of `/m/sync` gets an optional `onlineUserIds`: only people who share an open chat (direct or room) with the person asking. Search results for other people show no status.
4. The chat list shows a filled dot (online) or a ring (offline) on the picture; the open chat says "Online" or "Offline", a room chat "2 online". With an older server, or while the server cannot be reached, nothing is shown.

## Alternatives

- A saved "last seen" time in the database: a write for every request, and it keeps a record of people's habits. Not needed for online or offline.
- A live connection (WebSocket): a second kind of connection only for this.

## Consequences

- Somebody whose window is hidden and who is not in a call shows as offline after about a minute, because a hidden app makes no requests (unless "Check for calls while hidden" is on). Closing the app or signing out takes up to 75 seconds to show.
- It works for one API process. With several, the times would have to be shared.
- There is no switch to hide your own status. The phone app counts as online while it asks for messages, but does not show the status of others yet.
- Needs a server update; no database change for the online status.

## Addendum: ticks (2026-12-25)

**[original request, yours]** "also add read reciept double tick, single tick and golden tick".

**[decision]**

1. **One tick:** the server has your message. **Two ticks:** the other person's app has it. **Two golden ticks** on a small dark chip: the chat was open on their screen. The chip keeps gold visible on your gold bubble and gives "read" its own shape, not only a color. Each has its word (Sent, Delivered, Read) as tooltip and for screen readers. The chat list shows the ticks of your last message too.
2. **Read** uses the read position the server already kept (`dm_reads`). A chat now counts as read only while the window is shown.
3. **Delivered:** an app asks for "messages after number X", so it has everything up to X. The server saves the highest X per account (`dm_profiles.delivered_id`, migration 0008), and writes only when it grows.
4. In a room chat the ticks follow the person who is furthest behind. Guests are not counted: they have no stored chat.
5. `GET /m/sync` answers with `receipts` and a `receiptsTag`; the app sends the tag back and gets the receipts only when they changed. An older server sends no tag, so the app neither asks nor shows ticks.

**Consequences**

- Needs a server update with a small database change (one column): first `pnpm --filter @hostbridge/api db:migrate`, then `pnpm services:up:preprod` (which only replaces the server program and **does not change the database**; the new program fails on a database without the new columns).
- A hidden app that is not in a call asks for nothing, so a message to it stays at one tick until the window is shown.
- Messages read in the chat panel of a call do not count as read; only the Messages screen does. Call cards have no ticks.
- There is no switch to hide that you read a message. The phone app reports "read" and "delivered" but shows no ticks yet.

## Addendum 2: who may see it (2026-12-25)

**[decision]** In a direct chat, a person's online status shows only after that person wrote or read something in the chat. Before, opening a chat with a stranger was enough to watch them. In room chats nothing changes. The "delivered" number is limited to the newest message of the chat, so it says nothing about other chats. Needs a server update, no database change.
