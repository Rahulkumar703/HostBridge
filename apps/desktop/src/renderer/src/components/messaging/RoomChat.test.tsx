// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { writeMessage } from '../messageInputTesting';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DmStore } from '../../messaging/dmStore';
import {
  ANA,
  ME,
  conv,
  fakeApi,
  msg,
  roomConv,
  type FakeMessagingApi,
} from '../../messaging/fixtures';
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

const NO_NEWS = { messages: [], conversations: [], cursor: '7', hasMore: false };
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

  it('shows open rooms as tiles with only Join, and hides ended rooms', async () => {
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
    // No remove button: a room is ended in Settings > My rooms.
    const buttons = within(items[0] as HTMLElement).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Join room ABC-DEFG-HJK']);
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

describe('who is online', () => {
  it('shows it in the list and the open chat, in words too', async () => {
    api.conversations.mockResolvedValue([conv(), roomConv()]);
    api.sync.mockResolvedValue({ ...NO_NEWS, onlineUserIds: [ANA] });
    await show();
    await flush();
    const ana = screen.getByRole('button', { name: /^Ana, online/ });
    expect(within(ana).getByTestId('online-mark').getAttribute('data-online')).toBe('true');
    fireEvent.click(ana);
    await flush();
    expect(screen.getByText('Online')).toBeTruthy();
    const list = within(screen.getByRole('list', { name: 'Conversations' }));
    fireEvent.click(list.getByRole('button', { name: /^Room/ }));
    await flush();
    expect(screen.getByText('1 online')).toBeTruthy();
  });

  it('says offline, and nothing at all with a server that does not know', async () => {
    api.conversations.mockResolvedValue([conv()]);
    api.sync.mockResolvedValue({ ...NO_NEWS, onlineUserIds: [] });
    await show();
    await flush();
    expect(screen.getByRole('button', { name: /^Ana, offline/ })).toBeTruthy();
    api.sync.mockResolvedValue(NO_NEWS);
    fireEvent.click(screen.getByRole('button', { name: /^Ana, offline/ }));
    await flush();
    await flush();
    expect(screen.queryByText(/^(Online|Offline)$/)).toBeNull();
    expect(screen.queryByTestId('online-mark')).toBeNull();
  });
});

describe('ticks on my messages', () => {
  const receipt = (deliveredId: string, readId: string) => ({
    receipts: [{ conversationId: conv().id, deliveredId, readId }],
    receiptsTag: `t${deliveredId}-${readId}`,
  });
  const states = () =>
    within(screen.getByRole('log'))
      .queryAllByRole('img', { name: /^(Sent|Delivered|Read)$/ })
      .map((el) => el.getAttribute('aria-label'));

  async function openAna() {
    const mine = (id: string) => msg(id, { text: `m${id}`, senderId: ME });
    api.conversations.mockResolvedValue([conv({ lastMessage: mine('9') })]);
    api.messages.mockResolvedValue({
      messages: [mine('9'), mine('8'), mine('7'), msg('6', { text: 'theirs' })],
      nextBefore: null,
    });
    await show();
    fireEvent.click(screen.getByRole('button', { name: /^Ana/ }));
    await flush();
    await flush();
  }

  it('shows one tick for sent, two for delivered and golden ones for read', async () => {
    api.sync.mockResolvedValue({ ...NO_NEWS, ...receipt('8', '7') });
    await openAna();
    expect(states()).toEqual(['Read', 'Delivered', 'Sent']);
    const list = within(screen.getByRole('list', { name: 'Conversations' }));
    expect(list.getByRole('img', { name: 'Sent' })).toBeTruthy();
  });

  it('shows none with an older server, and does not ask it for receipts', async () => {
    api.sync.mockResolvedValue(NO_NEWS);
    await openAna();
    expect(states()).toEqual([]);
    expect(api.sync.mock.calls.every((c) => c[4] === undefined)).toBe(true);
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
    writeMessage(screen.getByRole('textbox'), 'hello');
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await flush();
    expect(api.sendRoomMessage).toHaveBeenCalled();
  });
});

describe('the clip in Messages', () => {
  const saved = { t: 1, kind: 'line', who: 'Ana', src: 'mic', text: 'See you at five' } as const;
  const history = {
    sessions: vi.fn(async () => [{ session: 's', start: 1, end: 2, count: 1, answers: 0 }]),
    get: vi.fn(async () => [saved]),
  };
  beforeEach(() => vi.stubGlobal('hostbridge', { ...window.hostbridge, history }));
  afterEach(() => vi.unstubAllGlobals());
  const sendCaptions = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Attach' }));
    expect(screen.getByRole('group', { name: 'Emoji' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Captions' }));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /1 line/ }));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Send captions' }));
    await flush();
    expect(screen.getByText('Sent to the chat.')).toBeTruthy();
  };

  it('sends saved captions of a call with this person to them, not to the room', async () => {
    const call = msg('6', { kind: 'call_invite', text: null, roomCode: 'ABCDEFGHJK' });
    api.conversations.mockResolvedValue([conv({ lastMessage: call })]);
    api.messages.mockResolvedValue({ messages: [call], nextBefore: null });
    await show();
    fireEvent.click(screen.getByRole('button', { name: /^Ana/ }));
    await flush();
    await sendCaptions();
    expect(history.sessions).toHaveBeenCalledWith('ABCDEFGHJK');
    expect(api.sendSubtitles.mock.lastCall?.[1]).toBe(conv().id);
    expect(JSON.stringify(api.sendSubtitles.mock.lastCall?.[3])).toContain('See you at five');
    expect(api.sendRoomSubtitles).not.toHaveBeenCalled();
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
