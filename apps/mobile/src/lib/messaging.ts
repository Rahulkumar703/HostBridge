import {
  anyConversationListResponseSchema,
  directConversationSchema,
  dmMessageSchema,
  dmProfileSchema,
  messagePageResponseSchema,
  recentRoomsResponseSchema,
  roomMessageResponseSchema,
  startCallResponseSchema,
  syncResponseSchema,
  userSearchResponseSchema,
  type AnyConversation,
  type DmCallMedia,
  type DmMessage,
  type DmPeer,
  type DmProfile,
  type MessagePageResponse,
  type RecentRoom,
  type RoomMessageResponse,
  type StartCallResponse,
  type SyncResponse,
} from '@hostbridge/shared';
import { z } from 'zod';
import { ApiFailure, call } from './api';

const openAnswerSchema = z.union([directConversationSchema, anyConversationListResponseSchema]);

/** Direct-message endpoints (ADR-0025). Every call needs the signed-in access token. */
export const dm = {
  me: (url: string, token: string): Promise<DmProfile> =>
    call(url, '/m/me', dmProfileSchema, { accessToken: token }),
  setDiscoverable: (url: string, token: string, discoverable: boolean): Promise<DmProfile> =>
    call(url, '/m/me', dmProfileSchema, { body: { discoverable }, accessToken: token }),
  searchUsers: async (url: string, token: string, q: string): Promise<DmPeer[]> =>
    (
      await call(url, `/m/users?q=${encodeURIComponent(q)}`, userSearchResponseSchema, {
        accessToken: token,
      })
    ).users,
  // The shared schema file documents the answer of this call as either shape; accept both.
  openConversation: async (
    url: string,
    token: string,
    userId: string,
  ): Promise<AnyConversation> => {
    const answer = await call(url, '/m/conversations', openAnswerSchema, {
      body: { userId },
      accessToken: token,
    });
    const found = 'conversations' in answer ? answer.conversations[0] : answer;
    if (!found) throw new ApiFailure('server_error', 'Something went wrong on the server.');
    return found;
  },
  conversations: async (url: string, token: string): Promise<AnyConversation[]> =>
    (await call(url, '/m/conversations', anyConversationListResponseSchema, { accessToken: token }))
      .conversations,
  messages: (
    url: string,
    token: string,
    conversationId: string,
    before?: string,
  ): Promise<MessagePageResponse> =>
    call(
      url,
      `/m/conversations/${conversationId}/messages?limit=30${before ? `&before=${before}` : ''}`,
      messagePageResponseSchema,
      { accessToken: token },
    ),
  send: (
    url: string,
    token: string,
    conversationId: string,
    text: string,
    clientId: string,
  ): Promise<DmMessage> =>
    call(url, `/m/conversations/${conversationId}/messages`, dmMessageSchema, {
      body: { text, clientId },
      accessToken: token,
    }),
  markRead: (
    url: string,
    token: string,
    conversationId: string,
    lastReadId: string,
  ): Promise<void> =>
    call(url, `/m/conversations/${conversationId}/read`, null, {
      body: { lastReadId },
      accessToken: token,
    }),
  startCall: (
    url: string,
    token: string,
    conversationId: string,
    media: DmCallMedia,
  ): Promise<StartCallResponse> =>
    call(url, `/m/conversations/${conversationId}/calls`, startCallResponseSchema, {
      body: { media },
      accessToken: token,
    }),
  sync: (url: string, token: string, after: string, callAfter?: string): Promise<SyncResponse> =>
    call(
      url,
      `/m/sync?after=${after}${callAfter ? `&callAfter=${callAfter}` : ''}&wait=0`,
      syncResponseSchema,
      { accessToken: token },
    ),
  /** Rooms the signed-in user joined before (ADR-0028). */
  recentRooms: async (url: string, token: string): Promise<RecentRoom[]> =>
    (await call(url, '/m/rooms/recent', recentRoomsResponseSchema, { accessToken: token })).rooms,
  removeRecentRoom: (url: string, token: string, code: string): Promise<void> =>
    call(url, `/m/rooms/recent/${code}`, null, { method: 'DELETE', accessToken: token }),
  /** Save an in-call message for the room chat. The same clientId again is safe. */
  sendRoomMessage: (
    url: string,
    token: string,
    code: string,
    text: string,
    clientId: string,
  ): Promise<RoomMessageResponse> =>
    call(url, `/m/rooms/${code}/messages`, roomMessageResponseSchema, {
      body: { text, clientId },
      accessToken: token,
    }),
};
