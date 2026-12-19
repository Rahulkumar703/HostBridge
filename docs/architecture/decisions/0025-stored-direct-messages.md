# ADR-0025: Stored direct messages (chat-first mobile app)

Status: Accepted (user request 2026-12-19); backend built, not yet used by a released client
Date: 2026-12-19
Relates to: ADR-0015 (in-call chat), ADR-0024 (mobile app), `requirement.md` out-of-scope list
Statement kinds: (original requirement), (decision) = chosen, (recommendation) = advice, (fact) = checked.

## Context
- (original requirement) `requirement.md` lists "chat history" as out of scope.
- (decision) On 2026-12-19 the user explicitly asked for a WhatsApp-like, chat-first mobile app with stored 1:1 messages. This ADR records that this overrides the out-of-scope line **for direct messages only**.
- (decision) In-call chat (ADR-0015) stays exactly as it is: LiveKit data packets, never stored. Nothing said in a call is written to the database.

## Decision
- (decision) A separate module under `/m` in the API (`apps/api/src/messaging`), shared schemas in `packages/shared/src/messaging.ts`. Desktop behaviour and existing routes are unchanged.
- (decision) Tables: `dm_profiles`, `dm_conversations` (one per pair, `user_a < user_b` enforced), `dm_messages` (ever-increasing id used as cursor; text or call invitation; unique `(sender_id, client_id)` so a retried send returns the same message), `dm_reads`. Deleting an account deletes its conversations and messages (cascade).
- (decision) Only members can read a conversation; anyone else gets `not_found`.
- (decision) **Discoverable by default, with an opt-out** (`POST /m/me`). Search matches the start of a display name or an exact email, needs 2+ characters, returns at most 20 `{id, displayName}` pairs and never an email. Hidden people and "no match" look identical. Existing conversations keep working after someone hides.
- (decision) A call from a conversation creates a normal room with the same limits and `room_create` audit as `POST /rooms`, and stores a `call_invite` message (room code and voice/video). A second call by the same person in the same conversation within 60 seconds reuses the open room.
- (decision) Limits per account: send 30/min, search 30/min, sync 60/min, call start 10 per 10 min; request body 4 KB; text 1..2000 characters after cleaning; pages of at most 50.
- (decision) Retention: messages older than `DM_RETENTION_DAYS` (default 365) are deleted by a purge that runs now and then (one request in a hundred, like the rate-limit purge).
- (decision) Live updates by long polling (`GET /m/sync?wait=`): the server re-checks every 2 seconds and holds no database connection between checks. No audit rows for individual messages (they would copy content metadata into a second table).

## Alternatives considered
- WebSocket or server-sent events: need a long-lived connection per client and do not fit the serverless-portable API (rule: `src/index.ts` stays portable).
- Push notifications now: need a Google/Apple account and cost; deferred.
- Search by exact email only: safer, but people rarely know each other's email; kept as an additional exact match.
- End-to-end encryption: large design effort; deferred.

## Consequences and risks
- (fact) **Messages are stored as plain text at rest** in Postgres. Anyone with database or backup access can read them. This is a new privacy risk compared with the rest of the system, which stores no content. Disk or database encryption and backups are the host's job. (recommendation) Tell users that messages are stored on the server.
- (decision) Account deletion removes the person's messages, including those the other person saw.
- A migration (`0002_stored_direct_messages`) adds four tables. It is applied by the operator, not by the app.

## Deferred
Push notifications, end-to-end encryption, edit/delete/unsend, group chats, attachments and images, typing and presence, read receipts shown to the sender, blocking and reporting, per-user message export, search inside messages.

## Verify later
Behaviour with many sync clients (database load of 2-second checks), purge timing on a large table, long-poll behaviour behind the production proxy (timeouts above 25 s), privacy notice wording.
