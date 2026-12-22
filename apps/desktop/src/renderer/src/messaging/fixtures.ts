import type {
  DirectConversation,
  DmMessage,
  RoomConversation,
  SubtitleCard,
} from '@hostbridge/shared';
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

export const ROOM_CONV = '66666666-6666-4666-8666-666666666666';
export const BOB_ID = '44444444-4444-4444-8444-444444444444';

export function roomConv(over: Partial<RoomConversation> = {}): RoomConversation {
  const last = msg('7', { conversationId: ROOM_CONV, senderId: ANA, text: 'hi all' });
  return {
    kind: 'room',
    id: ROOM_CONV,
    code: 'ABCDEFGHJK',
    title: 'Room',
    memberCount: 3,
    members: [
      { id: ME, displayName: 'Me' },
      { id: ANA, displayName: 'Ana Lee' },
      { id: BOB_ID, displayName: 'Bob' },
    ],
    ownerId: ME,
    lastMessage: last,
    unread: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    lastMessageAt: last.createdAt,
    closed: false,
    ...over,
  };
}

export function conv(over: Partial<DirectConversation> = {}): DirectConversation {
  const last = msg('5');
  return {
    kind: 'direct',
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
    recentRooms: vi.fn(async () => []),
    removeRecentRoom: vi.fn(async () => undefined),
    sendRoomMessage: vi.fn(async (_t: string, _c: string, text: string, clientId: string) => ({
      conversationId: ROOM_CONV,
      message: msg('11', { conversationId: ROOM_CONV, senderId: ME, text, clientId }),
      stored: true,
    })),
    sendSubtitles: vi.fn(async (_t: string, c: string, clientId: string, card: SubtitleCard) =>
      msg('11', {
        conversationId: c,
        senderId: ME,
        kind: 'subtitle',
        text: `Subtitles (${card.lines.length} lines)`,
        subtitle: card,
        clientId,
      }),
    ),
    sendRoomSubtitles: vi.fn(
      async (_t: string, _c: string, clientId: string, card: SubtitleCard) => ({
        conversationId: ROOM_CONV,
        message: msg('12', {
          conversationId: ROOM_CONV,
          senderId: ME,
          kind: 'subtitle',
          text: `Subtitles (${card.lines.length} lines)`,
          subtitle: card,
          clientId,
        }),
        stored: true,
      }),
    ),
    deleteMessage: vi.fn(async (_t: string, c: string, id: string) =>
      msg(id, { conversationId: c, senderId: ME, text: null, deleted: true }),
    ),
    deleteRoomMessage: vi.fn(async (_t: string, _c: string, id: string) =>
      msg(id, { conversationId: ROOM_CONV, senderId: ME, text: null, deleted: true }),
    ),
    sync: vi.fn(async (_t: string, after: string) => ({
      messages: [],
      conversations: [],
      cursor: after,
      hasMore: false,
    })),
  } as unknown as FakeMessagingApi;
}
