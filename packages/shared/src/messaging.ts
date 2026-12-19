import { z } from 'zod';
import { cleanChatText } from './chat';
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
export const dmMessageIdSchema = z.string().regex(/^[0-9]{1,19}$/, 'Invalid message id');
const isoTime = z.string();

/** The text of a message: cleaned like chat text, then 1..DM_TEXT_MAX characters. */
export const dmTextSchema = z
  .string()
  .transform(cleanChatText)
  .pipe(z.string().min(1).max(DM_TEXT_MAX));

export const dmCallMediaSchema = z.enum(['voice', 'video']);
export type DmCallMedia = z.infer<typeof dmCallMediaSchema>;

export const dmMessageKindSchema = z.enum(['text', 'call_invite']);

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
});
export type StartCallResponse = z.infer<typeof startCallResponseSchema>;

/** Query of GET /m/sync: everything after the highest message id the app already has. */
export const syncQuerySchema = z.strictObject({
  after: dmMessageIdSchema.default('0'),
  wait: z.coerce.number().int().min(0).max(DM_SYNC_WAIT_MAX_SECONDS).default(0),
});
export type SyncQuery = z.infer<typeof syncQuerySchema>;

export const syncResponseSchema = z.object({
  /** Oldest first, at most DM_SYNC_MAX_MESSAGES. */
  messages: z.array(dmMessageSchema).max(DM_SYNC_MAX_MESSAGES),
  /** Conversations that changed (new message or new read position), with fresh unread counts. */
  conversations: z.array(conversationSchema).max(DM_CONVERSATIONS_MAX),
  /** Pass as `after` next time. */
  cursor: dmMessageIdSchema,
  /** More messages wait: ask again at once. */
  hasMore: z.boolean(),
});
export type SyncResponse = z.infer<typeof syncResponseSchema>;
