import { z } from 'zod';
import { CHAT_MAX_TEXT, cleanChatText, cleanMultilineText } from './chat';
import { roomCodeSchema } from './room-code';

/** Stored direct messages (ADR-0025). Separate from in-call chat (ADR-0015), which is not stored. */
export const DM_TEXT_MAX = 2000;
/** A page of messages: default and largest size. */
export const DM_PAGE_DEFAULT = 30;
export const DM_PAGE_MAX = 50;
/** The most conversations in one list answer. */
export const DM_CONVERSATIONS_MAX = 50;
/** The most people in one search answer, and the shortest search text. */
export const DM_SEARCH_MAX_RESULTS = 20;
export const DM_SEARCH_MIN_CHARS = 2;
/** Unread counts stop here ("99+"). */
export const DM_UNREAD_CAP = 99;
/** The most new messages one sync answer holds. */
export const DM_SYNC_MAX_MESSAGES = 200;
/** The longest a sync request may wait for news, in seconds. */
export const DM_SYNC_WAIT_MAX_SECONDS = 25;
/** A call invitation rings this long; a new call for the same conversation reuses the room. */
export const CALL_RING_SECONDS = 60;
/** Default days a message is kept (server setting DM_RETENTION_DAYS). */
export const DM_RETENTION_DAYS_DEFAULT = 365;

const uuid = z.string().uuid();
/** Message ids are 64-bit numbers, sent as decimal strings (JavaScript cannot hold them all). */
export const dmMessageIdSchema = z
  .string()
  .regex(/^[0-9]{1,19}$/, 'Invalid message id')
  .refine(
    (id) => !/^[0-9]{1,19}$/.test(id) || BigInt(id) <= 9_223_372_036_854_775_807n,
    'Invalid message id',
  );
const isoTime = z.string();

/** Subtitles sent into a chat (ADR-0030). */
export const SUBTITLE_LINES_MAX = 40;
export const SUBTITLE_SPEAKER_MAX = 40;
export const SUBTITLE_LINE_TEXT_MAX = 4000;
export const SUBTITLE_TOTAL_CHARS_MAX = 8000;
export const SUBTITLE_TITLE_MAX = 60;

/** One transcript line. `atMs` is the offset from the first line of the card. */
export const subtitleLineSchema = z.strictObject({
  speaker: z
    .string()
    .max(SUBTITLE_SPEAKER_MAX * 4)
    .transform(cleanChatText)
    .pipe(z.string().min(1).max(SUBTITLE_SPEAKER_MAX)),
  source: z.enum(['microphone', 'screen']).nullable(),
  text: z
    .string()
    // Cap before cleaning so a huge line is refused cheaply.
    .max(SUBTITLE_LINE_TEXT_MAX * 2)
    .transform(cleanMultilineText)
    .pipe(z.string().min(1).max(SUBTITLE_LINE_TEXT_MAX)),
  atMs: z.number().int().min(0).max(86_400_000),
});
export type SubtitleLine = z.infer<typeof subtitleLineSchema>;

/** A block of subtitle lines: at most 40 lines and 8000 characters of speaker plus text. */
export const subtitleCardSchema = z
  .strictObject({
    lines: z.array(subtitleLineSchema).min(1).max(SUBTITLE_LINES_MAX),
    startedAt: z.string().datetime({ offset: true }),
    title: z
      .string()
      .transform(cleanChatText)
      .pipe(z.string().min(1).max(SUBTITLE_TITLE_MAX))
      .optional(),
  })
  .refine(
    (card) =>
      card.lines.reduce((n, l) => n + l.text.length + l.speaker.length, 0) <=
      SUBTITLE_TOTAL_CHARS_MAX,
    {
      message: 'Subtitles are too long',
    },
  );
export type SubtitleCard = z.infer<typeof subtitleCardSchema>;

/** The text of a message: cleaned like chat text, then 1..DM_TEXT_MAX characters. */
export const dmTextSchema = z
  .string()
  .transform(cleanChatText)
  .pipe(z.string().min(1).max(DM_TEXT_MAX));

export const dmCallMediaSchema = z.enum(['voice', 'video']);
export type DmCallMedia = z.infer<typeof dmCallMediaSchema>;

export const dmMessageKindSchema = z.enum(['text', 'call_invite', 'subtitle']);

/** GET /m/me and the answer of POST /m/me. */
export const dmProfileSchema = z.object({ discoverable: z.boolean() });
export type DmProfile = z.infer<typeof dmProfileSchema>;

/** Body of POST /m/me. */
export const updateDmProfileRequestSchema = z.strictObject({ discoverable: z.boolean() });
export type UpdateDmProfileRequest = z.infer<typeof updateDmProfileRequestSchema>;

/** Query of GET /m/users. Matches the start of a display name or an exact email. */
export const userSearchQuerySchema = z.strictObject({
  q: z.string().trim().min(DM_SEARCH_MIN_CHARS).max(254),
});
export type UserSearchQuery = z.infer<typeof userSearchQuerySchema>;

/** Someone another person may start a conversation with. Never an email. */
export const dmPeerSchema = z.object({ id: uuid, displayName: z.string() });
export type DmPeer = z.infer<typeof dmPeerSchema>;

export const userSearchResponseSchema = z.object({
  users: z.array(dmPeerSchema).max(DM_SEARCH_MAX_RESULTS),
});
export type UserSearchResponse = z.infer<typeof userSearchResponseSchema>;

/** Body of POST /m/conversations. */
export const openConversationRequestSchema = z.strictObject({ userId: uuid });
export type OpenConversationRequest = z.infer<typeof openConversationRequestSchema>;

/** How a call ended up (set on the call card message by the server). */
export const callOutcomeSchema = z.object({
  answeredAt: isoTime.nullable(),
  endedAt: isoTime.nullable(),
  durationSeconds: z.number().min(0).nullable(),
});
export type CallOutcome = z.infer<typeof callOutcomeSchema>;

/** One message. `text` is set for kind "text"; `roomCode` and `callMedia` for "call_invite". */
export const dmMessageSchema = z.object({
  id: dmMessageIdSchema,
  conversationId: uuid,
  senderId: uuid,
  kind: dmMessageKindSchema,
  text: z.string().nullable(),
  roomCode: roomCodeSchema.nullable(),
  callMedia: dmCallMediaSchema.nullable(),
  clientId: uuid,
  createdAt: isoTime,
  /** Outcome of the call for call cards; absent or null on old payloads and text messages. */
  call: callOutcomeSchema.nullable().optional(),
  /** Set for kind "subtitle" (then `text` is the preview "Subtitles (N lines)"); null or absent otherwise. */
  subtitle: subtitleCardSchema.nullable().optional(),
  /**
   * True after the sender deleted it for everyone: `text` and `subtitle` are then null. Absent
   * means false (old payloads, and clients that build messages by hand).
   */
  deleted: z.boolean().optional(),
});
export type DmMessage = z.infer<typeof dmMessageSchema>;

export const conversationSchema = z.object({
  id: uuid,
  peer: dmPeerSchema,
  lastMessage: dmMessageSchema.nullable(),
  /** Messages from the other person after the last one you read, at most DM_UNREAD_CAP. */
  unread: z.number().int().min(0).max(DM_UNREAD_CAP),
  createdAt: isoTime,
  lastMessageAt: isoTime.nullable(),
});
export type Conversation = z.infer<typeof conversationSchema>;

/** Answer of GET /m/conversations (POST /m/conversations answers with one conversationSchema). */
export const conversationListResponseSchema = z.object({
  conversations: z.array(conversationSchema).max(DM_CONVERSATIONS_MAX),
});
export type ConversationListResponse = z.infer<typeof conversationListResponseSchema>;

/** A 1:1 conversation with an explicit kind (old payloads without `kind` parse as 'direct'). */
export const directConversationSchema = conversationSchema.extend({
  kind: z.literal('direct').default('direct'),
});
export type DirectConversation = z.infer<typeof directConversationSchema>;

export const ROOM_MEMBERS_MAX = 8;

/** The group chat of a room (ADR-0028). */
export const roomConversationSchema = z.object({
  kind: z.literal('room'),
  id: uuid,
  code: roomCodeSchema,
  title: z.string(),
  memberCount: z.number().int().min(0),
  members: z.array(dmPeerSchema).max(ROOM_MEMBERS_MAX),
  ownerId: uuid,
  lastMessage: dmMessageSchema.nullable(),
  unread: z.number().int().min(0).max(DM_UNREAD_CAP),
  createdAt: isoTime,
  lastMessageAt: isoTime.nullable(),
  closed: z.boolean(),
});
export type RoomConversation = z.infer<typeof roomConversationSchema>;

/** Room chat first: it needs kind 'room'; anything else parses as direct. */
export const anyConversationSchema = z.union([roomConversationSchema, directConversationSchema]);
export type AnyConversation = z.infer<typeof anyConversationSchema>;

export const anyConversationListResponseSchema = z.object({
  conversations: z.array(anyConversationSchema).max(DM_CONVERSATIONS_MAX),
});
export type AnyConversationListResponse = z.infer<typeof anyConversationListResponseSchema>;

/** Body of POST /m/rooms/:code/messages (in-call message, stored only for account users). */
export const sendRoomMessageRequestSchema = z.strictObject({
  text: dmTextSchema.pipe(z.string().max(CHAT_MAX_TEXT)),
  clientId: uuid,
});
export type SendRoomMessageRequest = z.infer<typeof sendRoomMessageRequestSchema>;

/** Body of POST /m/rooms/:code/subtitles. Same routing, auth and idempotency as in-call messages. */
export const sendRoomSubtitlesRequestSchema = z.strictObject({
  clientId: uuid,
  card: subtitleCardSchema,
});
export type SendRoomSubtitlesRequest = z.infer<typeof sendRoomSubtitlesRequestSchema>;

/** Preview text of a subtitle message in lists. */
export function subtitlePreview(lineCount: number): string {
  return `Subtitles (${lineCount} ${lineCount === 1 ? 'line' : 'lines'})`;
}

export const roomMessageResponseSchema = z.object({
  conversationId: uuid,
  message: dmMessageSchema,
  stored: z.boolean(),
});
export type RoomMessageResponse = z.infer<typeof roomMessageResponseSchema>;

/** A room the signed-in user joined before (GET /m/rooms/recent). */
export const recentRoomSchema = z.object({
  code: roomCodeSchema,
  lastJoinedAt: isoTime,
  state: z.enum(['open', 'ended']),
  expiresAt: isoTime,
  title: z.string().nullable().optional(),
});
export type RecentRoom = z.infer<typeof recentRoomSchema>;

export const recentRoomsResponseSchema = z.object({ rooms: z.array(recentRoomSchema).max(50) });
export type RecentRoomsResponse = z.infer<typeof recentRoomsResponseSchema>;

/** Query of GET /m/conversations/:id/messages. `before` is a message id (newest page first). */
export const messagePageQuerySchema = z.strictObject({
  before: dmMessageIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(DM_PAGE_MAX).default(DM_PAGE_DEFAULT),
});
export type MessagePageQuery = z.infer<typeof messagePageQuerySchema>;

export const messagePageResponseSchema = z.object({
  /** Newest first. */
  messages: z.array(dmMessageSchema).max(DM_PAGE_MAX),
  /** Pass as `before` for the next older page; null when there is none. */
  nextBefore: dmMessageIdSchema.nullable(),
});
export type MessagePageResponse = z.infer<typeof messagePageResponseSchema>;

/** Body of POST /m/conversations/:id/messages. Sending the same clientId again is safe. */
export const sendMessageRequestSchema = z.strictObject({ text: dmTextSchema, clientId: uuid });
export type SendMessageRequest = z.infer<typeof sendMessageRequestSchema>;

/** Body of POST /m/conversations/:id/read. */
export const markReadRequestSchema = z.strictObject({ lastReadId: dmMessageIdSchema });
export type MarkReadRequest = z.infer<typeof markReadRequestSchema>;

/** Body of POST /m/conversations/:id/calls. */
export const startCallRequestSchema = z.strictObject({ media: dmCallMediaSchema });
export type StartCallRequest = z.infer<typeof startCallRequestSchema>;

export const startCallResponseSchema = z.object({
  roomCode: roomCodeSchema,
  message: dmMessageSchema,
  /** True when the conversation already had a live call and this request joined it. */
  joined: z.boolean().optional(),
});
export type StartCallResponse = z.infer<typeof startCallResponseSchema>;

/** Query of GET /m/sync: everything after the highest message id the app already has. */
export const syncQuerySchema = z.strictObject({
  after: dmMessageIdSchema.default('0'),
  /** Highest call-update cursor the app has. */
  callAfter: dmMessageIdSchema.optional(),
  /** Highest delete revision the app has (messages deleted for everyone after it come back). */
  deletedAfter: dmMessageIdSchema.optional(),
  wait: z.coerce.number().int().min(0).max(DM_SYNC_WAIT_MAX_SECONDS).default(0),
});
export type SyncQuery = z.infer<typeof syncQuerySchema>;

export const syncResponseSchema = z.object({
  /** Oldest first, at most DM_SYNC_MAX_MESSAGES. */
  messages: z.array(dmMessageSchema).max(DM_SYNC_MAX_MESSAGES),
  /** Conversations that changed (new message or new read position), with fresh unread counts. */
  conversations: z.array(anyConversationSchema).max(DM_CONVERSATIONS_MAX),
  /** Call cards whose outcome changed. */
  callUpdates: z
    .array(z.object({ messageId: dmMessageIdSchema, call: callOutcomeSchema }))
    .optional(),
  /** Pass as `callAfter` next time. */
  callCursor: dmMessageIdSchema.optional(),
  /** Messages deleted for everyone after `deletedAfter`, as tombstones (`deleted: true`). */
  deletedMessages: z.array(dmMessageSchema).max(DM_SYNC_MAX_MESSAGES).optional(),
  /** Pass as `deletedAfter` next time. */
  deletedCursor: dmMessageIdSchema.optional(),
  /** Ids of room chats still open; clients drop other room chats. */
  roomConversationIds: z.array(uuid).optional(),
  /** Pass as `after` next time. */
  cursor: dmMessageIdSchema,
  /** More messages wait: ask again at once. */
  hasMore: z.boolean(),
});
export type SyncResponse = z.infer<typeof syncResponseSchema>;
