import {
  conversationListResponseSchema,
  conversationSchema,
  dmMessageSchema,
  dmProfileSchema,
  messagePageResponseSchema,
  startCallResponseSchema,
  syncResponseSchema,
  userSearchResponseSchema,
  type Conversation,
  type DmCallMedia,
  type DmMessage,
  type DmPeer,
  type DmProfile,
  type MessagePageResponse,
  type StartCallResponse,
  type SyncResponse,
} from '@hostbridge/shared';
import { ApiError, apiRequest } from './apiClient';

/** Direct-message endpoints (ADR-0025). Every call needs the signed-in access token. */
export interface MessagingApi {
  me(token: string): Promise<DmProfile>;
  setDiscoverable(token: string, discoverable: boolean): Promise<DmProfile>;
  searchUsers(token: string, q: string): Promise<DmPeer[]>;
  openConversation(token: string, userId: string): Promise<Conversation>;
  conversations(token: string): Promise<Conversation[]>;
  messages(token: string, conversationId: string, before?: string): Promise<MessagePageResponse>;
  send(token: string, conversationId: string, text: string, clientId: string): Promise<DmMessage>;
  markRead(token: string, conversationId: string, lastReadId: string): Promise<void>;
  startCall(token: string, conversationId: string, media: DmCallMedia): Promise<StartCallResponse>;
  sync(token: string, after: string): Promise<SyncResponse>;
}

// The shared schema file documents the answer of "open" as either shape; accept both (as the phone).

const anyJson = { parse: (data: unknown): unknown => data };

export function createMessagingApi(getApiUrl: () => Promise<string>): MessagingApi {
  async function call<T>(
    token: string,
    path: string,
    schema: { parse(data: unknown): T } | null,
    body?: unknown,
  ): Promise<T> {
    const data = await apiRequest({
      apiUrl: await getApiUrl(),
      path,
      method: body === undefined ? 'GET' : 'POST',
      body,
      accessToken: token,
    });
    return (schema ? schema.parse(data) : undefined) as T;
  }
  const conv = (id: string) => `/m/conversations/${encodeURIComponent(id)}`;
  return {
    me: (token) => call(token, '/m/me', dmProfileSchema),
    setDiscoverable: (token, discoverable) =>
      call(token, '/m/me', dmProfileSchema, { discoverable }),
    searchUsers: async (token, q) =>
      (await call(token, `/m/users?q=${encodeURIComponent(q)}`, userSearchResponseSchema)).users,
    openConversation: async (token, userId) => {
      const answer = await call(token, '/m/conversations', anyJson, { userId });
      const single = conversationSchema.safeParse(answer);
      const found = single.success
        ? single.data
        : conversationListResponseSchema.parse(answer).conversations[0];
      if (!found) throw new ApiError(500, null);
      return found;
    },
    conversations: async (token) =>
      (await call(token, '/m/conversations', conversationListResponseSchema)).conversations,
    messages: (token, id, before) =>
      call(
        token,
        `${conv(id)}/messages?limit=30${before ? `&before=${encodeURIComponent(before)}` : ''}`,
        messagePageResponseSchema,
      ),
    send: (token, id, text, clientId) =>
      call(token, `${conv(id)}/messages`, dmMessageSchema, { text, clientId }),
    markRead: (token, id, lastReadId) => call(token, `${conv(id)}/read`, null, { lastReadId }),
    startCall: (token, id, media) =>
      call(token, `${conv(id)}/calls`, startCallResponseSchema, { media }),
    sync: (token, after) =>
      call(token, `/m/sync?after=${encodeURIComponent(after)}&wait=0`, syncResponseSchema),
  };
}
