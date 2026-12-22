// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DmStore } from '../../messaging/dmStore';
import { ANA, CONV, ME, conv, fakeApi, msg, type FakeMessagingApi } from '../../messaging/fixtures';
import { MessagingHome } from './MessagingHome';
import { DiscoverySwitch } from './DiscoverySwitch';

const BOB = '44444444-4444-4444-8444-444444444444';
const CONV2 = '55555555-5555-4555-8555-555555555555';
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

async function show(callsDisabled = false) {
  store.start(ME);
  render(
    <MessagingHome
      store={store}
      myId={ME}
      myName="Me"
      rooms={<p>rooms pane</p>}
      callsDisabled={callsDisabled}
      onCall={onCall}
      onJoin={onJoin}
      onOpenSettings={vi.fn()}
    />,
  );
  await flush();
}

const openChat = async () => {
  fireEvent.click(screen.getByRole('button', { name: /^Ana/ }));
  await flush();
};

describe('conversation list and rail', () => {
  it('lists conversations with the last message and an unread badge on the rail', async () => {
    api.conversations.mockResolvedValue([conv({ unread: 3 })]);
    await show();
    const list = screen.getByRole('list', { name: 'Conversations' });
    expect(within(list).getByText('hello 5')).toBeTruthy();
    expect(within(list).getByRole('button', { name: 'Ana, 3 unread' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Direct Messages, 3 unread' })).toBeTruthy();
  });

  it('shows a call icon row text for an invite', async () => {
    const invite = msg('6', {
      kind: 'call_invite',
      text: null,
      roomCode: 'ABCDEFGHJK',
      callMedia: 'video',
    });
    api.conversations.mockResolvedValue([conv({ lastMessage: invite })]);
    await show();
    expect(screen.getByText('Video call')).toBeTruthy();
  });

  it('switches to the rooms pane from the rail', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Rooms' }));
    expect(screen.getByText('rooms pane')).toBeTruthy();
  });
});

describe('global search in the sidebar', () => {
  const box = () => screen.getByLabelText('Find or start a conversation');
  const type = (value: string) => fireEvent.change(box(), { target: { value } });

  it('has only Direct Messages, Rooms and Settings on the rail', async () => {
    await show();
    const names = within(screen.getByRole('navigation', { name: 'Main' }))
      .getAllByRole('button')
      .map((b) => b.getAttribute('title'));
    expect(names).toEqual(['Direct Messages', 'Rooms', 'Settings']);
  });

  it('filters conversations by name and by last message text, without a server call', async () => {
    await show();
    type('hello');
    expect(screen.getByRole('button', { name: /^Ana/ })).toBeTruthy();
    type('zed');
    expect(screen.getByText('No conversations match')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Ana/ })).toBeNull();
    type('an');
    expect(screen.getByRole('button', { name: /^Ana/ })).toBeTruthy();
    expect(api.searchUsers).not.toHaveBeenCalled();
  });

  it('shows People only from 2 characters, after the debounce', async () => {
    api.searchUsers.mockResolvedValue([{ id: BOB, displayName: 'Bob C' }]);
    await show();
    type('b');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(api.searchUsers).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'People' })).toBeNull();
    type('bo');
    type('bob');
    expect(screen.getByText('Searching…')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(api.searchUsers).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(api.searchUsers).toHaveBeenCalledTimes(1);
    expect(api.searchUsers).toHaveBeenCalledWith('token', 'bob');
    expect(screen.getByRole('button', { name: 'Message Bob C' })).toBeTruthy();
  });

  it('shows a person once: not again in People when they already have a conversation', async () => {
    api.searchUsers.mockResolvedValue([
      { id: ANA, displayName: 'Ana' },
      { id: BOB, displayName: 'Bob An' },
    ]);
    await show();
    type('an');
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.queryByRole('button', { name: 'Message Ana' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Message Bob An' })).toBeTruthy();
  });

  it('opens a person conversation and clears the search', async () => {
    api.searchUsers.mockResolvedValue([{ id: BOB, displayName: 'Bob C' }]);
    api.openConversation.mockResolvedValue(
      conv({ id: CONV2, peer: { id: BOB, displayName: 'Bob C' } }),
    );
    await show();
    type('bob');
    await act(() => vi.advanceTimersByTimeAsync(500));
    fireEvent.click(screen.getByRole('button', { name: 'Message Bob C' }));
    await flush();
    expect(api.openConversation).toHaveBeenCalledWith('token', BOB);
    expect((box() as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('textbox', { name: 'Message Bob C' })).toBeTruthy();
  });

  it('says No people found with the same words whoever is missing', async () => {
    await show();
    type('zed');
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByText('No people found')).toBeTruthy();
  });

  it('shows an error row when the search fails', async () => {
    api.searchUsers.mockRejectedValue(new Error('x'));
    await show();
    type('ana');
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByRole('alert').textContent).toContain('Could not search');
  });
});

describe('the open conversation', () => {
  it('sends with Enter, keeps the text with Shift+Enter, and shows the message at once', async () => {
    await show();
    await openChat();
    const box = screen.getByRole('textbox', { name: 'Message Ana' }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'line one' } });
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(api.send).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(box.value).toBe('');
    expect(screen.getByText('line one')).toBeTruthy();
    expect(screen.getByText('Sending…')).toBeTruthy();
    await flush();
    expect(api.send).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Sending…')).toBeNull();
  });

  it('offers Retry for a message that failed', async () => {
    api.send.mockRejectedValueOnce(new Error('x'));
    await show();
    await openChat();
    const box = screen.getByRole('textbox', { name: 'Message Ana' });
    fireEvent.change(box, { target: { value: 'oops' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await flush();
    expect(api.send).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('shows a counter near the limit only', async () => {
    await show();
    await openChat();
    const box = screen.getByRole('textbox', { name: 'Message Ana' });
    fireEvent.change(box, { target: { value: 'a'.repeat(100) } });
    expect(screen.queryByText(/ \/ 2000/)).toBeNull();
    fireEvent.change(box, { target: { value: 'a'.repeat(1900) } });
    expect(screen.getByText('1900 / 2000')).toBeTruthy();
  });

  it('marks the conversation read when it is opened with unread messages', async () => {
    api.conversations.mockResolvedValue([conv({ unread: 1 })]);
    await show();
    await openChat();
    expect(api.markRead).toHaveBeenCalledWith('token', CONV, '5');
    expect(screen.queryByRole('button', { name: 'Direct Messages, 1 unread' })).toBeNull();
  });

  it('starts voice and video calls from the header', async () => {
    await show();
    await openChat();
    fireEvent.click(screen.getByRole('button', { name: 'Start voice call with Ana' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start video call with Ana' }));
    expect(onCall).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: CONV }), 'voice');
    expect(onCall).toHaveBeenNthCalledWith(2, expect.objectContaining({ id: CONV }), 'video');
  });

  it('disables the call buttons while a call is being set up', async () => {
    await show(true);
    await openChat();
    expect(
      (screen.getByRole('button', { name: 'Start voice call with Ana' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

describe('message bubbles', () => {
  it('puts my messages right and theirs left, with time inside and no name text', async () => {
    api.messages.mockResolvedValue({
      messages: [msg('2', { text: 'mine', senderId: ME }), msg('1', { text: 'theirs' })],
      nextBefore: null,
    });
    await show();
    await openChat();
    const log = screen.getByRole('log');
    expect(screen.getByText('mine').closest('[data-side]')?.getAttribute('data-side')).toBe('mine');
    expect(screen.getByText('theirs').closest('[data-side]')?.getAttribute('data-side')).toBe(
      'theirs',
    );
    for (const el of within(log).queryAllByText('Ana')) {
      expect(el.closest('[role="img"]')).toBeTruthy();
    }
    expect(within(log).getAllByRole('img', { name: 'Ana' })).toHaveLength(1);
    expect(screen.getByText('theirs').parentElement?.querySelector('time')).toBeTruthy();
  });

  it('shows one avatar per group, on the last bubble', async () => {
    api.messages.mockResolvedValue({
      messages: [msg('2', { text: 'second' }), msg('1', { text: 'first' })],
      nextBefore: null,
    });
    await show();
    await openChat();
    const avatars = within(screen.getByRole('log')).getAllByRole('img', { name: 'Ana' });
    expect(avatars).toHaveLength(1);
    const second = screen.getByText('second').closest('[data-side]');
    expect(second?.contains(avatars[0] ?? null)).toBe(true);
    expect(avatars[0]?.getAttribute('title')).toBe('Ana');
  });
});

describe('call invitation cards', () => {
  const invite = (ageSeconds: number) =>
    msg('6', {
      kind: 'call_invite',
      text: null,
      roomCode: 'ABCDEFGHJK',
      callMedia: 'video',
      createdAt: new Date(Date.now() - ageSeconds * 1000).toISOString(),
    });

  it('offers Join while ringing and joins with the invite media', async () => {
    api.messages.mockResolvedValue({ messages: [invite(10)], nextBefore: null });
    await show();
    await openChat();
    expect(screen.getByText('Video call', { selector: 'span.text-sm' })).toBeTruthy();
    expect(screen.getByTestId('call-icon-video')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Join video call' }));
    expect(onJoin).toHaveBeenCalledWith('ABCDEFGHJK', 'video');
  });

  it('shows Missed call after the ring time, with no Join', async () => {
    api.messages.mockResolvedValue({ messages: [invite(90)], nextBefore: null });
    await show();
    await openChat();
    expect(screen.getByText('Missed video call')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Call back, missed video call, / })).toBeTruthy();
    expect(screen.getByTestId('call-icon-video')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Join/ })).toBeNull();
  });

  it('calls back with the same media when a missed card is clicked', async () => {
    api.messages.mockResolvedValue({ messages: [invite(90)], nextBefore: null });
    await show();
    await openChat();
    fireEvent.click(screen.getByRole('button', { name: /^Call back, missed video call, / }));
    expect(onCall).toHaveBeenCalledWith(expect.objectContaining({ id: CONV }), 'video');
  });

  it('disables the missed card while a call starts', async () => {
    api.messages.mockResolvedValue({ messages: [invite(90)], nextBefore: null });
    await show(true);
    await openChat();
    const card = screen.getByRole('button', { name: /^Call back/ }) as HTMLButtonElement;
    expect(card.disabled).toBe(true);
  });

  it('does not make a ringing card clickable except its Join button', async () => {
    api.messages.mockResolvedValue({ messages: [invite(10)], nextBefore: null });
    await show();
    await openChat();
    expect(screen.queryByRole('button', { name: /^Call back/ })).toBeNull();
    expect(screen.getByRole('group', { name: /^Video call, / })).toBeTruthy();
  });

  it('puts a card on the side of whoever started the call', async () => {
    const mineCard = msg('7', {
      kind: 'call_invite',
      text: null,
      roomCode: 'ABCDEFGHJK',
      callMedia: 'voice',
      senderId: ME,
      createdAt: new Date(Date.now() - 90000).toISOString(),
    });
    api.messages.mockResolvedValue({ messages: [mineCard, invite(90)], nextBefore: null });
    await show();
    await openChat();
    const sides = screen
      .getAllByRole('button', { name: /^Call back/ })
      .map((b) => b.closest('[data-side]')?.getAttribute('data-side'));
    expect(sides).toEqual(['theirs', 'mine']);
  });

  it('turns a ringing invitation into Missed call when the time runs out', async () => {
    api.messages.mockResolvedValue({ messages: [invite(55)], nextBefore: null });
    await show();
    await openChat();
    expect(screen.getByRole('button', { name: 'Join video call' })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(6000));
    expect(screen.queryByRole('button', { name: 'Join video call' })).toBeNull();
    expect(screen.getByText('Missed video call')).toBeTruthy();
  });
});

describe('Let others find me', () => {
  it('saves the choice through the store and shows it', async () => {
    store.start(ME);
    render(<DiscoverySwitch store={store} />);
    await flush();
    const toggle = screen.getByRole('switch', { name: /Let others find me/ });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await flush();
    expect(api.setDiscoverable).toHaveBeenCalledWith('token', false);
    expect(
      screen.getByRole('switch', { name: /Let others find me/ }).getAttribute('aria-checked'),
    ).toBe('false');
  });
});
