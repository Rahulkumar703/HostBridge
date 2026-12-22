// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DmStore } from '../../messaging/dmStore';
import { ME, conv, fakeApi, msg, roomConv, type FakeMessagingApi } from '../../messaging/fixtures';
import { ChatPanel } from '../ChatPanel';
import type { CallChat, ChatSnapshot } from '../../realtime/types';
import { MessagingHome } from './MessagingHome';

let api: FakeMessagingApi;
let store: DmStore;
const onCall = vi.fn();
const onJoin = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  Element.prototype.scrollIntoView = vi.fn();
  api = fakeApi();
  store = new DmStore({
    api,
    getAccessToken: async () => 'token',
    refreshAccessToken: async () => 'token',
    signOut: vi.fn(),
  });
});
afterEach(() => {
  cleanup();
  store.stop();
  vi.useRealTimers();
  onCall.mockReset();
  onJoin.mockReset();
});

const flush = () => act(() => vi.advanceTimersByTimeAsync(0));

async function show() {
  store.start(ME);
  render(
    <MessagingHome
      store={store}
      myId={ME}
      myName="Me"
      rooms={<p>rooms pane</p>}
      callsDisabled={false}
      onCall={onCall}
      onJoin={onJoin}
      onOpenSettings={vi.fn()}
    />,
  );
  await flush();
}

describe('recent rooms', () => {
  const recent = (code: string, state: 'open' | 'ended') => ({
    code,
    lastJoinedAt: new Date().toISOString(),
    state,
    expiresAt: '2099-01-01T00:00:00.000Z',
  });

  it('shows open rooms as tiles with Join and remove, and hides ended rooms', async () => {
    api.recentRooms.mockResolvedValue([
      recent('ABCDEFGHJK', 'open'),
      recent('KJHGFEDCBA', 'ended'),
    ]);
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Rooms' }));
    await flush();
    const list = screen.getByRole('list', { name: '' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(items[0]?.textContent).toContain('ABC-DEFG-HJK');
    expect(screen.queryByText('KJH-GFED-CBA')).toBeNull();
    expect(
      within(items[0] as HTMLElement).getByRole('button', { name: /^Join room/ }),
    ).toBeTruthy();

    fireEvent.click(within(items[0] as HTMLElement).getByRole('button', { name: /^Remove room/ }));
    await flush();
    expect(api.removeRecentRoom).toHaveBeenCalledWith('token', 'ABCDEFGHJK');
    expect(screen.queryByText('ABC-DEFG-HJK')).toBeNull();
    expect(screen.getByText('No recent rooms')).toBeTruthy();
  });

  it('shows an empty state when every recent room has ended', async () => {
    api.recentRooms.mockResolvedValue([recent('KJHGFEDCBA', 'ended')]);
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Rooms' }));
    await flush();
    expect(screen.getByText('No recent rooms')).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('joins an open recent room with the plain code', async () => {
    api.recentRooms.mockResolvedValue([recent('ABCDEFGHJK', 'open')]);
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Rooms' }));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /^Join room/ }));
    expect(onJoin).toHaveBeenCalledWith('ABCDEFGHJK', 'video');
  });
});

describe('room chats', () => {
  it('lists a room chat with title, last sender and unread, and opens it with a Join call button', async () => {
    api.conversations.mockResolvedValue([conv(), roomConv({ unread: 2 })]);
    await show();
    const list = screen.getByRole('list', { name: 'Conversations' });
    const row = within(list).getByRole('button', { name: 'Room ABCDE-FGHJK · 3 people, 2 unread' });
    expect(row.textContent).toContain('Ana Lee: hi all');
    fireEvent.click(row);
    await flush();
    expect(screen.getByRole('heading', { name: 'Room ABCDE-FGHJK · 3 people' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Start voice call/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Start video call/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Join call/ }));
    expect(onJoin).toHaveBeenCalledWith('ABCDEFGHJK', 'voice');
  });

  it('shows the sender name of another member on hover and sends through the room endpoint', async () => {
    api.conversations.mockResolvedValue([roomConv()]);
    api.messages.mockResolvedValue({
      messages: [msg('8', { conversationId: roomConv().id, text: 'yo' })],
      nextBefore: null,
    });
    await show();
    fireEvent.click(screen.getByRole('button', { name: /^Room ABCDE/ }));
    await flush();
    expect(screen.getByRole('img', { name: 'Ana Lee' })).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await flush();
    expect(api.sendRoomMessage).toHaveBeenCalled();
  });
});

describe('call cards', () => {
  async function openWith(call: ReturnType<typeof msg>) {
    api.conversations.mockResolvedValue([conv({ lastMessage: call })]);
    api.messages.mockResolvedValue({ messages: [call], nextBefore: null });
    await show();
    fireEvent.click(screen.getByRole('button', { name: /^Ana/ }));
    await flush();
  }
  const invite = (call: object | null) =>
    msg('6', {
      kind: 'call_invite',
      text: null,
      roomCode: 'ABCDEFGHJK',
      callMedia: 'video',
      createdAt: new Date(Date.now() - 3_600_000).toISOString(),
      call: call as never,
    });

  it('an answered ended call shows its title and the duration on row two', async () => {
    await openWith(
      invite({
        answeredAt: '2026-01-01T10:00:00Z',
        endedAt: '2026-01-01T10:12:05Z',
        durationSeconds: 725,
      }),
    );
    const card = screen.getByRole('group', { name: /^Video call/ });
    expect(card.textContent).toContain('Video call');
    expect(card.textContent).toContain('12 min 5 s');
  });

  it('an ongoing call shows In call with a live timer', async () => {
    await openWith(
      invite({
        answeredAt: new Date(Date.now() - 65_000).toISOString(),
        endedAt: null,
        durationSeconds: null,
      }),
    );
    expect(screen.getByRole('group', { name: /^Video call/ }).textContent).toMatch(
      /In call · 1:0\d/,
    );
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByRole('group', { name: /^Video call/ }).textContent).toMatch(
      /In call · 1:0[5-9]|1:1\d/,
    );
  });

  it('a missed call stays clickable to call back', async () => {
    await openWith(invite(null));
    fireEvent.click(screen.getByRole('button', { name: /^Call back, missed video call/ }));
    expect(onCall).toHaveBeenCalled();
  });
});

describe('in-call chat notice', () => {
  function source(extra: Partial<ChatSnapshot>): CallChat {
    const snapshot: ChatSnapshot = {
      items: [],
      unread: 0,
      chatClosed: false,
      ownerIdentity: null,
      meetingStartedAt: null,
      subtitlesOn: [],
      ...extra,
    };
    return {
      subscribe: () => () => undefined,
      getSnapshot: () => snapshot,
      send: async () => undefined,
      setOpen: () => undefined,
      setSubtitlesOn: () => undefined,
    };
  }

  it('tells guests their messages are not saved', () => {
    render(<ChatPanel chat={source({ saving: false })} />);
    expect(screen.getByText('Guest messages are not saved.')).toBeTruthy();
  });

  it('tells signed-in people their messages are saved until the room closes', () => {
    render(
      <ChatPanel chat={source({ saving: true, note: 'Could not save your last message.' })} />,
    );
    expect(
      screen.getByText('Messages from signed-in users are saved until the room closes.'),
    ).toBeTruthy();
    expect(screen.getByText('Could not save your last message.')).toBeTruthy();
  });
});
