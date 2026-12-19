// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DmStore } from '../../messaging/dmStore';
import { ANA, CONV, ME, conv, fakeApi, msg, type FakeMessagingApi } from '../../messaging/fixtures';
import { MessagingHome } from './MessagingHome';
import { DiscoverySwitch } from './DiscoverySwitch';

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

  it('filters the list from the search box', async () => {
    await show();
    fireEvent.change(screen.getByLabelText('Find or start a conversation'), {
      target: { value: 'zed' },
    });
    expect(screen.getByText('No conversation matches.')).toBeTruthy();
  });

  it('switches to the rooms pane from the rail', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Rooms' }));
    expect(screen.getByText('rooms pane')).toBeTruthy();
  });
});

describe('finding people', () => {
  async function toPeople() {
    await show();
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', {
        name: 'Find people',
      }),
    );
  }

  it('waits for 2 characters and debounces the search', async () => {
    await toPeople();
    const box = screen.getByLabelText('Search people by name or email');
    fireEvent.change(box, { target: { value: 'a' } });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(api.searchUsers).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: 'an' } });
    fireEvent.change(box, { target: { value: 'ana' } });
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(api.searchUsers).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(api.searchUsers).toHaveBeenCalledTimes(1);
    expect(api.searchUsers).toHaveBeenCalledWith('token', 'ana');
  });

  it('opens a conversation from a result with the Message button', async () => {
    api.searchUsers.mockResolvedValue([{ id: ANA, displayName: 'Ana B' }]);
    await toPeople();
    fireEvent.change(screen.getByLabelText('Search people by name or email'), {
      target: { value: 'ana' },
    });
    await act(() => vi.advanceTimersByTimeAsync(500));
    fireEvent.click(screen.getByRole('button', { name: 'Message Ana B' }));
    await flush();
    expect(api.openConversation).toHaveBeenCalledWith('token', ANA);
    expect(screen.getByRole('textbox', { name: 'Message Ana' })).toBeTruthy();
  });

  it('shows a message when the search fails', async () => {
    api.searchUsers.mockRejectedValue(new Error('x'));
    await toPeople();
    fireEvent.change(screen.getByLabelText('Search people by name or email'), {
      target: { value: 'ana' },
    });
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
    fireEvent.click(screen.getByRole('button', { name: 'Join video call' }));
    expect(onJoin).toHaveBeenCalledWith('ABCDEFGHJK', 'video');
  });

  it('shows Missed call after the ring time, with no Join', async () => {
    api.messages.mockResolvedValue({ messages: [invite(90)], nextBefore: null });
    await show();
    await openChat();
    expect(screen.getByText(/Missed call/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Join/ })).toBeNull();
  });

  it('turns a ringing invitation into Missed call when the time runs out', async () => {
    api.messages.mockResolvedValue({ messages: [invite(55)], nextBefore: null });
    await show();
    await openChat();
    expect(screen.getByRole('button', { name: 'Join video call' })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(6000));
    expect(screen.queryByRole('button', { name: 'Join video call' })).toBeNull();
    expect(screen.getByText(/Missed call/)).toBeTruthy();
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
