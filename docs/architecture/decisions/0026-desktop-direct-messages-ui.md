# ADR-0026: Desktop direct-messages UI (Discord-style home)

Status: Proposed (built by the frontend agent, not yet seen in the running app)
Date: 2026-12-19
Relates to: ADR-0025 (stored direct messages, `/m` endpoints), ADR-0024 (mobile app), ADR-0015 (in-call chat)
Statement kinds: (original requirement), (decision) = chosen, (recommendation) = advice, (fact) = checked.

## Context
- (decision) The user asked for the desktop app to look and work like Discord for messaging and to talk to the mobile app: discover people, send and receive stored direct messages, start voice or video calls from a conversation.
- (fact) The backend (`/m/*`, ADR-0025) and the phone client already exist. The renderer already calls the API with the Bearer token and the CSP allows the selected API origin, so no main, preload or IPC change is needed.

## Decision
- (decision) When signed in, the home screen is a three-column layout: rail (Direct Messages, Rooms, Settings), conversation sidebar, conversation pane. Signed-out and guest flows, the call view, settings and window behaviour are unchanged. `App` takes an optional `dm` store; without it the old signed-in home renders (this keeps older tests valid).
- (decision) Renderer data layer: `api/messagingClient.ts` (shared Zod schemas, `apiRequest`) and `messaging/dmStore.ts`, a plain class used with `useSyncExternalStore` (same style as `CallSession` and `AuthSession`).
- (decision) Same polling as the phone: `GET /m/sync?after=<maxId>`, every 3 s with a conversation open, every 10 s on the list, 30 s while in a call, exponential backoff on errors (cap 60 s). **No timer runs** while the window is hidden (page not visible or main reports the window hidden), or when signed out. Becoming visible again syncs at once. On 401: refresh the access token once (`AuthSession.refreshAccessToken`), retry once, then sign out.
- (decision) Shared logic moved from `apps/mobile/src/lib/dm.ts` to `packages/shared/src/dm-logic.ts` (merge and dedupe, unread, date rows, ring and missed rule, backoff, pending messages, search rule) with its tests. The phone keeps `lib/dm.ts` as a thin re-export so its screens did not change.
- (decision) Calls: `POST /m/conversations/:id/calls` then the existing join flow for the room code. A voice call joins with the camera off (new optional `JoinParams.startCamera`, default true). Invite cards use the same flow with their media. Call buttons are disabled while a call is connecting; during a call the home is not shown.
- (decision) "Let others find me" is a switch in Settings > Profile (`POST /m/me`).

## Alternatives considered
- A UI library or virtualised list: no new dependencies are allowed; the lists are small (50 conversations, 30 message pages).
- Long polling (`wait=`) like a push channel: not used, to match the phone and keep requests short.
- Native notifications: out of scope for now.

## Consequences and risks
- Messages are held in memory while signed in (all pages loaded in the session). Memory growth in a long session is not measured.
- Idle cost: while shown and signed in, one small request every 10 s. This is a deliberate change to the idle budget; it is not measured (NFR-01 requires hidden idle under 1% CPU; hidden means no timers).
- E2E specs that expect the old signed-in home need updating (see `docs/PROJECT_STATUS.md`).

## Not verified
- How any of it looks (no run of the app), 640 x 420 layout, keyboard and screen-reader use, a real desktop-to-phone conversation, memory and CPU with polling, the polling pause when the window is hidden with the real hide key.

## Amendment (global search)
- (decision) The separate Find people view and rail item are removed. The sidebar box "Find or start a conversation" filters existing conversations locally by name and last-message text and, from 2 characters (debounced), adds a People section from `GET /m/users?q=`. People who already have a conversation are not repeated; choosing one opens or creates the conversation and clears the box. Empty text is the same for hidden and missing people (no hint about opt-out). "Let others find me" stays in Settings.

- Amendment: call invitations render as a two-row card (round phone or camera icon, title, local time). Titles are "Voice call" or "Video call" while ringing, then "Missed call" or "Missed video call". Join shows only while ringing and only for the receiver.
- Amendment: the conversation pane uses WhatsApp-style bubbles (mine right and gold, theirs left and dark, grouped, time inside, avatar with the name on hover only on the last bubble of their group). Call cards sit on the sender's side; a missed card is a button that calls the person back with the same media.

- Amendment (ADR-0028, room chats and saved rooms): the conversation list also holds room chats (title "Room ABCDE-FGHJK · N people", stacked member initials, last sender and message, unread). A room chat replaces the call buttons with one "Join call" button and disappears when the room closes (`roomConversationIds` from `/m/sync`). The Rooms view lists recent rooms (`GET /m/rooms/recent`): open ones have Join and a remove button, ended ones are greyed with the word "Ended" and cannot be opened. Call cards: an answered call shows "Voice call" or "Video call" with "time · duration" on row 2 once ended, and "In call" with a live timer (only while the window is shown) while ongoing; missed cards still call back. Call outcomes arrive in `callUpdates` of `/m/sync` (`callAfter` = last `callCursor`). Not verified: how it looks in the running app, 640 x 420 layout, a real call with two accounts.
- Amendment (in-call chat, ADR-0028 amends ADR-0015): a send publishes a v2 packet (with a client id) on the data channel and, for signed-in people only, saves the message with `POST /m/rooms/:code/messages` (same client id on retry). Guests chat live only. The chat panel says "Messages from signed-in users are saved until the room closes." or "Guest messages are not saved.".

## Amendment (incoming call popup)

A call invitation from the other person that is still ringing (60 s) opens an Incoming call dialog (Accept or Decline; a small banner with Accept off while in a call). The list is polled every 3 s while the window is shown; a hidden window sends one small sync request every 15 s. The native notification needs the `notifications` permission, which is still denied (SEC-04); allowing it needs the user's approval.

- Amendment (ADR-0030, subtitles in chat): a message of kind `subtitle` shows as a card like the subtitle window (header "Subtitles · N lines · time", speaker badges, relative times, Show all, Copy). Signed-in people get a "Send to chat" button in the subtitle panel and in the saved-meeting popup (live packet while connected to that room, plus `POST /m/rooms/:code/subtitles`); guests only receive, live.
- Amendment 2026-12-21: the "Send to chat" button in the subtitle panel and in the saved-meeting popup no longer exists. Saved subtitles are shared from the chat composer's clip "Attach" popup (Subtitles tab) and from Settings > My rooms ("Share subtitles" dialog), both as text messages (see ADR-0030 amendment).

## Amendment 2026-12-22 (message menu: select, copy, forward, delete)
- (decision) A message has a context menu (right-click, Shift+F10 or ContextMenu key, or a "more" button on hover and focus): Select, Copy, Forward, Delete. Select mode shows a checkbox per message and a bar with the count, Forward, Delete and Cancel (Esc). The state lives in the open chat pane, not in the store.
- (decision) Forward uses the same target picker as "Share subtitles" (`ChatTargetPicker`): text as text, subtitle cards as cards, oldest first, one summary line per chat, failed chats stay selected. Call invitations cannot be forwarded. Sending into a room chat follows the room rules (in a call, or a participant for subtitles), so it may fail for rooms you are not in.
- (decision) Delete for me hides message ids on this PC only (localStorage key per account; no text stored); the store filters them out. Delete for everyone works on your own text and subtitle messages: `DELETE /m/conversations/:id/messages/:messageId` and `DELETE /m/rooms/:code/messages/:messageId` (same rate limit as sending) turn the row into a tombstone (`deleted_at`, `deleted_rev`, body and subtitle cleared, kind kept; check constraint relaxed for tombstones).
- (decision) The sync cursor is a message id and an edit keeps the id, so a tombstone would be missed. `/m/sync` therefore takes `deletedAfter` (a revision from sequence `dm_messages_deleted_rev_seq`) and answers `deletedMessages` and `deletedCursor`; a first sync only learns the current cursor (pages already carry tombstones). Deleted messages are `deleted: true` (optional field, absent means false, so the phone app keeps working) with `text` and `subtitle` null.
- Rollout: a new desktop app sends `deletedAfter`, which an old API rejects (strict query); update the API first. The phone app does not know the field and shows a tombstone as an empty text message until it is updated.
- Not verified: API integration tests (need Docker), the feature in the running app.

