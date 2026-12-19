import type { Conversation, DmMessage } from '@hostbridge/shared';
import { vi } from 'vitest';
import type { MessagingApi } from '../api/messagingClient';

export const ME = '11111111-1111-4111-8111-111111111111';
export const ANA = '22222222-2222-4222-8222-222222222222';
export const CONV = '33333333-3333-4333-8333-333333333333';

export function msg(id: string, over: Partial<DmMessage> = {}): DmMessage {
  return {
    id,
    conversationId: CONV,
    senderId: ANA,
    kind: 'text',
    text: `hello ${id}`,
    roomCode: null,
    callMedia: null,
    clientId: `00000000-0000-4000-8000-${id.padStart(12, '0')}`,
    createdAt: new Date().toISOString(),
    ...over,
  };
}

export function conv(over: Partial<Conversation> = {}): Conversation {
  const last = msg('5');
  return {
    id: CONV,
    peer: { id: ANA, displayName: 'Ana' },
    lastMessage: last,
    unread: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    lastMessageAt: last.createdAt,
    ...over,
  };
}

export type FakeMessagingApi = MessagingApi & {
  [K in keyof MessagingApi]: ReturnType<typeof vi.fn>;
};

export function fakeApi(): FakeMessagingApi {
  return {
    me: vi.fn(async () => ({ discoverable: true })),
    setDiscoverable: vi.fn(async (_t: string, discoverable: boolean) => ({ discoverable })),
    searchUsers: vi.fn(async () => []),
    openConversation: vi.fn(async () => conv()),
    conversations: vi.fn(async () => [conv()]),
    messages: vi.fn(async () => ({ messages: [msg('5')], nextBefore: null })),
    send: vi.fn(async (_t: string, _c: string, text: string, clientId: string) =>
      msg('9', { senderId: ME, text, clientId }),
    ),
    markRead: vi.fn(async () => undefined),
    startCall: vi.fn(async () => ({
      roomCode: 'ABCDEFGHJK',
      message: msg('10', {
        kind: 'call_invite',
        text: null,
        roomCode: 'ABCDEFGHJK',
        callMedia: 'voice',
      }),
    })),
    sync: vi.fn(async (_t: string, after: string) => ({
      messages: [],
      conversations: [],
      cursor: after,
      hasMore: false,
    })),
  } as unknown as FakeMessagingApi;
}
