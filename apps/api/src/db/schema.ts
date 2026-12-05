import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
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
    /** The owner locked the room: only the owner can get a token (ADR-0009). */
    locked: boolean('locked').notNull().default(false),
    /** The owner closed the chat: only the owner can publish data (ADR-0015). */
    chatClosed: boolean('chat_closed').notNull().default(false),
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
    /** Set when the owner removes this identity: it is then blocked for this room. */
    removedAt: time('removed_at'),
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
