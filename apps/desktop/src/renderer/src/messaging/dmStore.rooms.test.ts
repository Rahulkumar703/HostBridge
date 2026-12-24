import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DmStore } from './dmStore';
import {
  CONV,
  ME,
  ROOM_CONV,
  conv,
  fakeApi,
  msg,
  roomConv,
  type FakeMessagingApi,
} from './fixtures';

let api: FakeMessagingApi;
let store: DmStore;

beforeEach(() => {
  vi.useFakeTimers();
  api = fakeApi();
  store = new DmStore({
    api,
    getAccessToken: async () => 'token',
    refreshAccessToken: async () => 'token',
    signOut: vi.fn(),
  });
});
afterEach(() => {
  store.stop();
  vi.useRealTimers();
});

const flush = () => vi.advanceTimersByTimeAsync(0);
async function started() {
  store.start(ME);
  await flush();
}

describe('room conversations', () => {
  it('lists direct and room conversations together and hides closed room chats', async () => {
    api.conversations.mockResolvedValue([conv(), roomConv(), roomConv({ id: 'x', closed: true })]);
    await started();
    expect(
      store
        .getState()
        .conversations.map((c) => c.kind)
        .sort(),
    ).toEqual(['direct', 'room']);
  });

  it('drops a room chat that the sync no longer lists as open, with its messages', async () => {
    api.conversations.mockResolvedValue([conv(), roomConv()]);
    api.messages.mockResolvedValue({
      messages: [msg('8', { conversationId: ROOM_CONV })],
      nextBefore: null,
    });
    await started();
    await store.loadMessages(ROOM_CONV);
    expect(store.getState().messages[ROOM_CONV]).toHaveLength(1);
    api.sync.mockResolvedValue({
      messages: [],
      conversations: [],
      roomConversationIds: [],
      cursor: '8',
      hasMore: false,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(store.getState().conversations.map((c) => c.id)).toEqual([CONV]);
    expect(store.getState().messages[ROOM_CONV]).toBeUndefined();
  });

  it('sends in a room chat through the room endpoint and confirms the message', async () => {
    api.conversations.mockResolvedValue([roomConv()]);
    await started();
    store.send(roomConv(), 'hi room');
    expect(store.getState().messages[ROOM_CONV]?.[0]?.status).toBe('sending');
    await flush();
    expect(api.sendRoomMessage).toHaveBeenCalledWith(
      'token',
      'ABCDEFGHJK',
      'hi room',
      expect.any(String),
    );
    expect(api.send).not.toHaveBeenCalled();
    expect(store.getState().messages[ROOM_CONV]?.[0]?.status).toBeUndefined();
  });

  it('applies call updates from the sync and asks with the call cursor', async () => {
    const invite = msg('6', {
      kind: 'call_invite',
      text: null,
      roomCode: 'ABCDEFGHJK',
      callMedia: 'voice',
    });
    api.messages.mockResolvedValue({ messages: [invite], nextBefore: null });
    await started();
    await store.loadMessages(CONV);
    const call = {
      answeredAt: '2026-01-01T10:00:00Z',
      endedAt: '2026-01-01T10:05:00Z',
      durationSeconds: 300,
    };
    api.sync.mockResolvedValueOnce({
      messages: [],
      conversations: [],
      callUpdates: [{ messageId: '6', call }],
      callCursor: '42',
      cursor: '6',
      hasMore: false,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(store.getState().messages[CONV]?.find((m) => m.id === '6')?.call).toEqual(call);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(api.sync).toHaveBeenLastCalledWith('token', expect.any(String), '42');
  });

  it('shows an in-call message that the server stored once, even when it also arrives by sync', async () => {
    api.conversations.mockResolvedValue([roomConv()]);
    await started();
    const stored = msg('12', { conversationId: ROOM_CONV, senderId: ME, text: 'x' });
    store.adoptRoomMessage({ conversationId: ROOM_CONV, message: stored, stored: true });
    store.adoptRoomMessage({ conversationId: ROOM_CONV, message: stored, stored: true });
    expect(store.getState().messages[ROOM_CONV]).toHaveLength(1);
  });
});

describe('recent rooms', () => {
  const room = (code: string, state: 'open' | 'ended') => ({
    code,
    lastJoinedAt: '2026-01-01T00:00:00.000Z',
    state,
    expiresAt: '2026-01-02T00:00:00.000Z',
  });

  it('loads them when the view asked before the store started (the reply is not lost)', async () => {
    api.recentRooms.mockResolvedValue([room('ABCDEFGHJK', 'open')]);
    const early = store.loadRecentRooms();
    await started();
    await early;
    await flush();
    expect(store.getState().recentRooms).toHaveLength(1);
  });

  it('loads them and removes one at once, putting it back when the server refuses', async () => {
    api.recentRooms.mockResolvedValue([room('ABCDEFGHJK', 'open'), room('KJHGFEDCBA', 'ended')]);
    await started();
    await store.loadRecentRooms();
    expect(store.getState().recentRooms).toHaveLength(2);
    await store.removeRecentRoom('ABCDEFGHJK');
    expect(api.removeRecentRoom).toHaveBeenCalledWith('token', 'ABCDEFGHJK');
    expect(store.getState().recentRooms?.map((r) => r.code)).toEqual(['KJHGFEDCBA']);
    api.removeRecentRoom.mockRejectedValueOnce(new Error('x'));
    await store.removeRecentRoom('KJHGFEDCBA');
    expect(store.getState().recentRooms).toHaveLength(1);
    expect(store.getState().recentRoomsError).toBe(true);
  });
});
