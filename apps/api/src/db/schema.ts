import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  pgSequence,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** Shape of every timestamp column: with time zone, UTC. */
const time = (name: string) => timestamp(name, { withTimezone: true });

/** Accounts. Guests have no row here (decision D-08). */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Always stored lower-case. */
    email: text('email').notNull(),
    /** Argon2id hash. Never the password. */
    passwordHash: text('password_hash').notNull(),
    displayName: text('display_name').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('users_email_unique').on(table.email)],
);

/**
 * Refresh tokens. Only the hash of the token is stored. Each use creates a new row in the same
 * family and revokes the old one; presenting a revoked token revokes the whole family.
 */
export const refreshSessions = pgTable(
  'refresh_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    familyId: uuid('family_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: time('expires_at').notNull(),
    revokedAt: time('revoked_at'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('refresh_sessions_token_hash_unique').on(table.tokenHash),
    index('refresh_sessions_family_idx').on(table.familyId),
    index('refresh_sessions_user_idx').on(table.userId),
  ],
);

/** Counter for call outcome changes: sync clients ask for rooms with a higher `call_rev` (ADR-0028). */
export const roomsCallRevSeq = pgSequence('rooms_call_rev_seq');

/** Counter for "deleted for everyone": sync clients ask for messages with a higher `deleted_rev` (ADR-0026). */
export const dmMessagesDeletedRevSeq = pgSequence('dm_messages_deleted_rev_seq');

/** Rooms. A room exists only if an account created it. */
export const rooms = pgTable(
  'rooms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: time('created_at').notNull().defaultNow(),
    expiresAt: time('expires_at').notNull(),
    endedAt: time('ended_at'),
    /** The owner's last join (LiveKit webhook): the room lives 24 hours from it, at most 7 days (ADR-0009). */
    ownerLastJoinedAt: time('owner_last_joined_at'),
    /** The owner locked the room: only the owner can get a token (ADR-0009). */
    locked: boolean('locked').notNull().default(false),
    /** The owner closed the chat: only the owner can publish data (ADR-0015). */
    chatClosed: boolean('chat_closed').notNull().default(false),
    /** The owner turned microphones off for everyone else; kept after the call ends (ADR-0035). */
    micsOff: boolean('mics_off').notNull().default(false),
    /** The owner turned cameras off for everyone else; kept after the call ends (ADR-0035). */
    camerasOff: boolean('cameras_off').notNull().default(false),
    /** The 1:1 conversation the call was started from, if any (ADR-0028). */
    originConversationId: uuid('origin_conversation_id').references(
      (): AnyPgColumn => dmConversations.id,
      { onDelete: 'set null' },
    ),
    /** Two or more identities were connected at once (set from LiveKit webhooks). */
    answeredAt: time('answered_at'),
    /** Everyone left after the call was answered; cleared if the call resumes. */
    callEndedAt: time('call_ended_at'),
    /** Changes whenever the call outcome changes. */
    callRev: bigint('call_rev', { mode: 'bigint' })
      .notNull()
      .default(sql`nextval('rooms_call_rev_seq')`),
  },
  (table) => [
    uniqueIndex('rooms_code_unique').on(table.code),
    index('rooms_owner_idx').on(table.ownerId),
  ],
);

/** One row per join. Metadata only; no call content is ever stored. */
export const roomParticipants = pgTable(
  'room_participants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    /** Null for guests. */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    /** The LiveKit identity: `user:<uuid>` or `guest:<uuid>`. */
    identity: text('identity').notNull(),
    displayName: text('display_name').notNull(),
    joinedAt: time('joined_at').notNull().defaultNow(),
    leftAt: time('left_at'),
    /** Set when the media server reports the person connected (webhook). */
    connectedAt: time('connected_at'),
    /** Set when the owner removes this identity: it is then blocked for this room. */
    removedAt: time('removed_at'),
    /** The owner's choice for this person's microphone; null follows the room (ADR-0035). */
    micAllowed: boolean('mic_allowed'),
    /** The owner's choice for this person's camera; null follows the room (ADR-0035). */
    cameraAllowed: boolean('camera_allowed'),
  },
  (table) => [
    index('room_participants_room_idx').on(table.roomId),
    index('room_participants_room_identity_idx').on(table.roomId, table.identity),
  ],
);

/** What happened and who did it. No call content, passwords, tokens or codes in logs. */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    at: time('at').notNull().defaultNow(),
    /** register, login, login_failed, refresh, refresh_reuse, logout, room_create, room_join,
     *  room_leave, participant_remove, room_end */
    event: text('event').notNull(),
    actorIdentity: text('actor_identity'),
    roomId: uuid('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    /** Truncated network address, never the full one (privacy). */
    ipPrefix: text('ip_prefix'),
  },
  (table) => [index('audit_events_at_idx').on(table.at)],
);

/** Fixed-window counters for rate limiting. Serverless functions share no memory. */
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').notNull(),
    windowStart: time('window_start').notNull(),
    count: integer('count').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.key, table.windowStart] })],
);

export type User = typeof users.$inferSelect;
export type Room = typeof rooms.$inferSelect;

// ---- Stored direct messages (ADR-0025). Separate from in-call chat, which is never stored. ----

/** Per-account messaging settings. No row means the defaults (discoverable). */
export const dmProfiles = pgTable('dm_profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  discoverable: boolean('discoverable').notNull().default(true),
  /** The person's app has every message up to this id (the "delivered" ticks, ADR-0036). */
  deliveredId: bigint('delivered_id', { mode: 'bigint' })
    .notNull()
    .default(sql`0`),
  updatedAt: time('updated_at').notNull().defaultNow(),
});

/**
 * A conversation: `direct` is one per pair of accounts (`userA` is the smaller id); `room` is the
 * group chat of a room (ADR-0028) with no users here: members live in `dm_members`.
 */
export const dmConversations = pgTable(
  'dm_conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userA: uuid('user_a').references(() => users.id, { onDelete: 'cascade' }),
    userB: uuid('user_b').references(() => users.id, { onDelete: 'cascade' }),
    createdAt: time('created_at').notNull().defaultNow(),
    lastMessageAt: time('last_message_at'),
    /** direct, room */
    kind: text('kind').notNull().default('direct'),
    roomId: uuid('room_id')
      .unique('dm_conversations_room_unique')
      .references((): AnyPgColumn => rooms.id, { onDelete: 'cascade' }),
  },
  (table) => [
    check(
      'dm_conversations_shape',
      sql`(${table.kind} = 'direct' and ${table.userA} is not null and ${table.userB} is not null and ${table.userA} < ${table.userB} and ${table.roomId} is null)
        or (${table.kind} = 'room' and ${table.userA} is null and ${table.userB} is null and ${table.roomId} is not null)`,
    ),
    unique('dm_conversations_pair_unique').on(table.userA, table.userB),
    index('dm_conversations_a_idx').on(table.userA, table.lastMessageAt.desc()),
    index('dm_conversations_b_idx').on(table.userB, table.lastMessageAt.desc()),
  ],
);

/**
 * Who belongs to a conversation (both kinds). `visibleFromId` hides older messages from a late
 * joiner of a room chat; direct conversations use 0.
 */
export const dmMembers = pgTable(
  'dm_members',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => dmConversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    visibleFromId: bigint('visible_from_id', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    joinedAt: time('joined_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.userId] }),
    index('dm_members_user_idx').on(table.userId),
  ],
);

/** Rooms an account joined by code (recent rooms, ADR-0028). At most 50 per account. */
export const savedRooms = pgTable(
  'saved_rooms',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    lastJoinedAt: time('last_joined_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.roomId] }),
    index('saved_rooms_user_idx').on(table.userId, table.lastJoinedAt.desc()),
  ],
);

/** Stored messages. Plain text at rest (ADR-0025). The id only grows, so it works as a cursor. */
export const dmMessages = pgTable(
  'dm_messages',
  {
    id: bigint('id', { mode: 'bigint' }).primaryKey().generatedAlwaysAsIdentity(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => dmConversations.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** text, call_invite */
    kind: text('kind').notNull(),
    body: text('body'),
    roomCode: text('room_code'),
    /** voice, video (call_invite only) */
    callMedia: text('call_media'),
    /** Subtitle card (kind subtitle only; ADR-0030). `body` then holds the preview text. */
    subtitle: jsonb('subtitle'),
    /** Chosen by the sender's app; sending it again returns the same message. */
    clientId: uuid('client_id').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
    /** Set when the sender deleted it for everyone; body and subtitle are then cleared (a tombstone). */
    deletedAt: time('deleted_at'),
    /** Sequence value taken when deleted, so syncing apps can ask "deleted after X" (ids do not change). */
    deletedRev: bigint('deleted_rev', { mode: 'bigint' }),
  },
  (table) => [
    check('dm_messages_kind', sql`${table.kind} in ('text', 'call_invite', 'subtitle')`),
    check(
      'dm_messages_shape',
      sql`${table.deletedAt} is not null
        or (${table.kind} = 'text' and ${table.body} is not null and char_length(${table.body}) between 1 and 2000 and ${table.roomCode} is null and ${table.callMedia} is null and ${table.subtitle} is null)
        or (${table.kind} = 'call_invite' and ${table.roomCode} is not null and ${table.callMedia} in ('voice', 'video') and (${table.body} is null or char_length(${table.body}) between 1 and 2000) and ${table.subtitle} is null)
        or (${table.kind} = 'subtitle' and ${table.subtitle} is not null and ${table.body} is not null and char_length(${table.body}) between 1 and 2000 and ${table.roomCode} is null and ${table.callMedia} is null)`,
    ),
    unique('dm_messages_sender_client_unique').on(table.senderId, table.clientId),
    index('dm_messages_conversation_idx').on(table.conversationId, table.id),
    index('dm_messages_deleted_rev_idx').on(table.deletedRev),
    // Every sync looks up the call cards of a room code.
    index('dm_messages_call_room_idx')
      .on(table.roomCode)
      .where(sql`${table.kind} = 'call_invite'`),
  ],
);

/** How far each person has read in each conversation. */
export const dmReads = pgTable(
  'dm_reads',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => dmConversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lastReadId: bigint('last_read_id', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.conversationId, table.userId] })],
);
