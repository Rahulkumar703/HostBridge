import {
  anyConversationListResponseSchema,
  conversationListResponseSchema,
  directConversationSchema,
  dmMessageSchema,
  dmProfileSchema,
  messagePageResponseSchema,
  plainRoomCode,
  recentRoomsResponseSchema,
  roomMessageResponseSchema,
  startCallResponseSchema,
  syncResponseSchema,
  userSearchResponseSchema,
  type AnyConversation,
  type DirectConversation,
  type DmCallMedia,
  type DmMessage,
  type DmPeer,
  type DmProfile,
  type MessagePageResponse,
  type RecentRoom,
  type RoomMessageResponse,
  type SubtitleCard,
  type StartCallResponse,
  type SyncResponse,
} from '@hostbridge/shared';
import { ApiError, apiRequest } from './apiClient';

/** Direct-message and room-chat endpoints (ADR-0025, ADR-0028). Every call needs the access token. */
export interface MessagingApi {
  me(token: string): Promise<DmProfile>;
  setDiscoverable(token: string, discoverable: boolean): Promise<DmProfile>;
  searchUsers(token: string, q: string): Promise<DmPeer[]>;
  openConversation(token: string, userId: string): Promise<DirectConversation>;
  conversations(token: string): Promise<AnyConversation[]>;
  messages(token: string, conversationId: string, before?: string): Promise<MessagePageResponse>;
  send(token: string, conversationId: string, text: string, clientId: string): Promise<DmMessage>;
  /** Stores a subtitle card in a direct chat (POST /m/conversations/:id/subtitles). */
  sendSubtitles(
    token: string,
    conversationId: string,
    clientId: string,
    card: SubtitleCard,
  ): Promise<DmMessage>;
  markRead(token: string, conversationId: string, lastReadId: string): Promise<void>;
  startCall(token: string, conversationId: string, media: DmCallMedia): Promise<StartCallResponse>;
  /** `callAfter` is the highest call-update cursor the app has, `deletedAfter` the delete cursor. */
  sync(
    token: string,
    after: string,
    callAfter?: string,
    deletedAfter?: string,
  ): Promise<SyncResponse>;
  /** Deletes your own message for everyone (DELETE /m/conversations/:id/messages/:messageId). */
  deleteMessage(token: string, conversationId: string, messageId: string): Promise<DmMessage>;
  /** The same in a room chat (DELETE /m/rooms/:code/messages/:messageId). */
  deleteRoomMessage(token: string, code: string, messageId: string): Promise<DmMessage>;
  /** Saved rooms of the signed-in user (GET /m/rooms/recent). */
  recentRooms(token: string): Promise<RecentRoom[]>;
  /** Forgets a saved room (DELETE /m/rooms/recent/:code). */
  removeRecentRoom(token: string, code: string): Promise<void>;
  /** Stores an in-call message of an account user (POST /m/rooms/:code/messages). */
  sendRoomMessage(
    token: string,
    code: string,
    text: string,
    clientId: string,
  ): Promise<RoomMessageResponse>;
  /** Stores a block of subtitle lines in the room chat (POST /m/rooms/:code/subtitles, ADR-0030). */
  sendRoomSubtitles(
    token: string,
    code: string,
    clientId: string,
    card: SubtitleCard,
  ): Promise<RoomMessageResponse>;
}

// The shared schema file documents the answer of "open" as either shape; accept both (as the phone).

const anyJson = { parse: (data: unknown): unknown => data };

export function createMessagingApi(getApiUrl: () => Promise<string>): MessagingApi {
  async function call<T>(
    token: string,
    path: string,
    schema: { parse(data: unknown): T } | null,
    body?: unknown,
    method?: 'GET' | 'POST' | 'DELETE',
  ): Promise<T> {
    const data = await apiRequest({
      apiUrl: await getApiUrl(),
      path,
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      body,
      accessToken: token,
    });
    return (schema ? schema.parse(data) : undefined) as T;
  }
  const conv = (id: string) => `/m/conversations/${encodeURIComponent(id)}`;
  const plainCode = (code: string) => encodeURIComponent(plainRoomCode(code));
  return {
    me: (token) => call(token, '/m/me', dmProfileSchema),
    setDiscoverable: (token, discoverable) =>
      call(token, '/m/me', dmProfileSchema, { discoverable }),
    searchUsers: async (token, q) =>
      (await call(token, `/m/users?q=${encodeURIComponent(q)}`, userSearchResponseSchema)).users,
    openConversation: async (token, userId) => {
      const answer = await call(token, '/m/conversations', anyJson, { userId });
      const single = directConversationSchema.safeParse(answer);
      const found = single.success
        ? single.data
        : conversationListResponseSchema
            .parse(answer)
            .conversations.map((c) => directConversationSchema.parse(c))[0];
      if (!found) throw new ApiError(500, null);
      return found;
    },
    conversations: async (token) =>
      (await call(token, '/m/conversations', anyConversationListResponseSchema)).conversations,
    messages: (token, id, before) =>
      call(
        token,
        `${conv(id)}/messages?limit=30${before ? `&before=${encodeURIComponent(before)}` : ''}`,
        messagePageResponseSchema,
      ),
    send: (token, id, text, clientId) =>
      call(token, `${conv(id)}/messages`, dmMessageSchema, { text, clientId }),
    sendSubtitles: (token, id, clientId, card) =>
      call(token, `${conv(id)}/subtitles`, dmMessageSchema, { clientId, card }),
    markRead: (token, id, lastReadId) => call(token, `${conv(id)}/read`, null, { lastReadId }),
    startCall: (token, id, media) =>
      call(token, `${conv(id)}/calls`, startCallResponseSchema, { media }),
    sync: (token, after, callAfter, deletedAfter) =>
      call(
        token,
        `/m/sync?after=${encodeURIComponent(after)}${
          callAfter ? `&callAfter=${encodeURIComponent(callAfter)}` : ''
        }${deletedAfter ? `&deletedAfter=${encodeURIComponent(deletedAfter)}` : ''}&wait=0`,
        syncResponseSchema,
      ),
    deleteMessage: (token, id, messageId) =>
      call(
        token,
        `${conv(id)}/messages/${encodeURIComponent(messageId)}`,
        dmMessageSchema,
        undefined,
        'DELETE',
      ),
    deleteRoomMessage: (token, code, messageId) =>
      call(
        token,
        `/m/rooms/${plainCode(code)}/messages/${encodeURIComponent(messageId)}`,
        dmMessageSchema,
        undefined,
        'DELETE',
      ),
    recentRooms: async (token) =>
      (await call(token, '/m/rooms/recent', recentRoomsResponseSchema)).rooms,
    removeRecentRoom: (token, code) =>
      call(token, `/m/rooms/recent/${plainCode(code)}`, null, undefined, 'DELETE'),
    sendRoomSubtitles: (token, code, clientId, card) =>
      call(token, `/m/rooms/${plainCode(code)}/subtitles`, roomMessageResponseSchema, {
        clientId,
        card,
      }),
    sendRoomMessage: (token, code, text, clientId) =>
      call(token, `/m/rooms/${plainCode(code)}/messages`, roomMessageResponseSchema, {
        text,
        clientId,
      }),
  };
}
