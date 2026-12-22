// @vitest-environment jsdom
import type { DmMessage, SubtitleCard } from '@hostbridge/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DmStore } from '../../messaging/dmStore';
import {
  ANA,
  CONV,
  ME,
  ROOM_CONV,
  conv,
  fakeApi,
  msg,
  roomConv,
  type FakeMessagingApi,
} from '../../messaging/fixtures';
import { ChatPanel } from '../ChatPanel';
import type { CallChat, ChatSnapshot } from '../../realtime/types';
import { MessagingHome } from './MessagingHome';

const BOB = '44444444-4444-4444-8444-444444444444';
const CONV2 = '55555555-5555-4555-8555-555555555555';
const CARD: SubtitleCard = {
  lines: [{ speaker: 'Ann', source: null, text: 'What is DNS?', atMs: 0 }],
  startedAt: '2026-01-01T00:00:00.000Z',
};
let api: FakeMessagingApi;
let store: DmStore;
let copied: ReturnType<typeof vi.fn>;

function page(messages: DmMessage[]) {
  api.messages.mockResolvedValue({ messages, nextBefore: null });
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  copied = vi.fn(async () => undefined);
  (window as unknown as { hostbridge: unknown }).hostbridge = { copySubtitleText: copied };
  localStorage.clear();
  api = fakeApi();
  api.conversations.mockResolvedValue([
    conv(),
    conv({
      id: CONV2,
      peer: { id: BOB, displayName: 'Bob' },
      lastMessage: msg('2', { conversationId: CONV2, senderId: BOB }),
    }),
  ]);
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
});

async function show(messages: DmMessage[]) {
  page(messages);
  store.start(ME);
  render(
    <MessagingHome
      store={store}
      myId={ME}
      myName="Me"
      rooms={<p>rooms pane</p>}
      callsDisabled={false}
      onCall={vi.fn()}
      onJoin={vi.fn()}
      onOpenSettings={vi.fn()}
    />,
  );
  fireEvent.click(await screen.findByRole('button', { name: /^Ana/ }));
  await screen.findByRole('log');
}

const bubble = (text: string) => screen.getByText(text).closest('[data-side]') as HTMLElement;
const menuOf = () => screen.getByRole('menu', { name: 'Message actions' });
const item = (name: string) => within(menuOf()).getByRole('menuitem', { name });

describe('message menu', () => {
  it('opens on right-click with Select, Copy, Forward, Delete; Escape closes and returns focus', async () => {
    await show([msg('5', { text: 'hello there' })]);
    fireEvent.contextMenu(bubble('hello there'));
    expect(
      within(menuOf())
        .getAllByRole('menuitem')
        .map((i) => i.textContent),
    ).toEqual(['Select', 'Copy', 'Forward', 'Delete']);
    await waitFor(() => expect(document.activeElement).toBe(item('Select')));
    fireEvent.keyDown(item('Select'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('Copy'));
    fireEvent.keyDown(item('Copy'), { key: 'End' });
    expect(document.activeElement).toBe(item('Delete'));
    fireEvent.keyDown(item('Delete'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('Select'));
    fireEvent.keyDown(item('Select'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: /^Actions for message from Ana/ }),
    );
  });

  it('opens from the keyboard (Shift+F10, ContextMenu key) and from the more button', async () => {
    await show([msg('5', { text: 'hello there' })]);
    const more = screen.getByRole('button', { name: /^Actions for message from Ana/ });
    fireEvent.keyDown(more, { key: 'F10', shiftKey: true });
    expect(menuOf()).toBeTruthy();
    fireEvent.keyDown(item('Select'), { key: 'Escape' });
    fireEvent.keyDown(more, { key: 'ContextMenu' });
    expect(menuOf()).toBeTruthy();
    fireEvent.keyDown(item('Select'), { key: 'Escape' });
    fireEvent.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(menuOf()).toBeTruthy();
  });

  it('copies the text', async () => {
    await show([msg('5', { text: 'hello there' })]);
    fireEvent.contextMenu(bubble('hello there'));
    fireEvent.click(item('Copy'));
    expect(copied).toHaveBeenCalledWith('hello there');
  });

  it('shows a deleted message as a grey placeholder with no text', async () => {
    await show([msg('5', { text: null, deleted: true })]);
    expect(screen.getByTestId('message-deleted').textContent).toBe('This message was deleted');
  });
});

describe('select mode', () => {
  it('Select starts it with a checkbox per message and "N selected"; Escape cancels', async () => {
    await show([msg('5', { text: 'second' }), msg('4', { text: 'first' })]);
    fireEvent.contextMenu(bubble('second'));
    fireEvent.click(item('Select'));
    const bar = screen.getByRole('toolbar', { name: 'Selected messages' });
    expect(within(bar).getByRole('status').textContent).toContain('1 selected');
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    fireEvent.click(bubble('first'));
    expect(within(bar).getByRole('status').textContent).toContain('2 selected');
    fireEvent.click(screen.getAllByRole('checkbox')[0] as HTMLElement);
    expect(within(bar).getByRole('status').textContent).toContain('1 selected');
    fireEvent.keyDown(screen.getByRole('log'), { key: 'Escape' });
    expect(screen.queryByRole('toolbar')).toBeNull();
    fireEvent.contextMenu(bubble('first'));
    fireEvent.click(item('Select'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('toolbar')).toBeNull();
  });
});

describe('forward', () => {
  it('sends several selected messages in order, text as text and a card as a card', async () => {
    await show([
      msg('6', { kind: 'subtitle', text: 'Subtitles (1 line)', subtitle: CARD }),
      msg('5', { text: 'second' }),
      msg('4', { text: 'first' }),
    ]);
    fireEvent.contextMenu(bubble('first'));
    fireEvent.click(item('Select'));
    fireEvent.click(bubble('second'));
    fireEvent.click(
      screen.getByRole('checkbox', { name: /^Select message from Ana/, checked: false }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Bob' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send to 1 chat' }));
    await screen.findByText(/Sent to Bob/, undefined, { timeout: 4000 });
    expect(api.send.mock.calls.map((c) => [c[1], c[2]])).toEqual([
      [CONV2, 'first'],
      [CONV2, 'second'],
    ]);
    expect(api.sendSubtitles).toHaveBeenCalledTimes(1);
    expect(api.sendSubtitles.mock.calls[0]?.[1]).toBe(CONV2);
    expect(api.sendSubtitles.mock.calls[0]?.[3]).toEqual(CARD);
    // Everything went: select mode ended.
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('keeps a failed chat selected and says so', async () => {
    api.send.mockRejectedValue(new Error('down'));
    await show([msg('5', { text: 'hi' })]);
    fireEvent.contextMenu(bubble('hi'));
    fireEvent.click(item('Forward'));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Bob' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send to 1 chat' }));
    await screen.findByText(/Could not send to Bob/);
    expect(screen.getByRole('button', { name: 'Remove Bob' })).toBeTruthy();
  });

  it('cannot forward a call invitation, and says why', async () => {
    await show([
      msg('5', { kind: 'call_invite', text: null, roomCode: 'ABCDEFGHJK', callMedia: 'voice' }),
    ]);
    fireEvent.contextMenu(
      screen.getByRole('group', { name: /call/i }).closest('[data-side]') as HTMLElement,
    );
    const forward = item('Forward');
    expect(forward.getAttribute('aria-disabled')).toBe('true');
    expect(forward.textContent).toContain('Call invitations cannot be forwarded.');
    expect(forward.getAttribute('aria-describedby')).toBeTruthy();
    fireEvent.click(forward);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('delete', () => {
  it('"Delete for me" hides the message on this PC and tells the server nothing', async () => {
    await show([msg('5', { text: 'theirs' }), msg('4', { text: 'other' })]);
    fireEvent.contextMenu(bubble('theirs'));
    fireEvent.click(item('Delete'));
    const dialog = await screen.findByRole('alertdialog');
    // Not my message: no "for everyone".
    expect(within(dialog).queryByRole('button', { name: /for everyone/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete for me' }));
    await waitFor(() => expect(screen.queryByText('theirs')).toBeNull());
    expect(screen.getByText('other')).toBeTruthy();
    expect(api.deleteMessage).not.toHaveBeenCalled();
  });

  it('"Delete for everyone" asks first, calls the API and shows the placeholder', async () => {
    await show([msg('5', { text: 'oops', senderId: ME })]);
    fireEvent.contextMenu(bubble('oops'));
    fireEvent.click(item('Delete'));
    const dialog = await screen.findByRole('alertdialog');
    expect(api.deleteMessage).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete for everyone' }));
    await screen.findByTestId('message-deleted');
    expect(api.deleteMessage).toHaveBeenCalledWith('token', CONV, '5');
    expect(screen.queryByText('oops')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('shows a problem and keeps the message when the server refuses', async () => {
    api.deleteMessage.mockRejectedValue(new Error('no'));
    await show([msg('5', { text: 'oops', senderId: ME })]);
    fireEvent.contextMenu(bubble('oops'));
    fireEvent.click(item('Delete'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete for everyone' }));
    await screen.findByRole('alert');
    expect(screen.getByText('oops')).toBeTruthy();
  });

  it('offers "for everyone" only when all selected messages are mine', async () => {
    await show([
      msg('5', { text: 'mine', senderId: ME }),
      msg('4', { text: 'theirs', senderId: ANA }),
    ]);
    fireEvent.contextMenu(bubble('mine'));
    fireEvent.click(item('Select'));
    fireEvent.click(bubble('theirs'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).queryByRole('button', { name: /for everyone/ })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Delete for me' })).toBeTruthy();
  });
});

describe('room chat and in-call chat', () => {
  it('deletes your own room message for everyone through the room route', async () => {
    api.conversations.mockResolvedValue([roomConv()]);
    page([msg('8', { conversationId: ROOM_CONV, text: 'room oops', senderId: ME })]);
    store.start(ME);
    render(
      <MessagingHome
        store={store}
        myId={ME}
        myName="Me"
        rooms={<p>rooms pane</p>}
        callsDisabled={false}
        onCall={vi.fn()}
        onJoin={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: /^Room ABCDE/ }));
    await screen.findByText('room oops');
    fireEvent.contextMenu(bubble('room oops'));
    fireEvent.click(item('Delete'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete for everyone' }));
    await screen.findByTestId('message-deleted');
    expect(api.deleteRoomMessage).toHaveBeenCalledWith('token', 'ABCDEFGHJK', '8');
  });

  it('the in-call chat offers Copy only (it has no stored message to delete or forward)', async () => {
    const snapshot: ChatSnapshot = {
      items: [
        {
          id: 'a',
          kind: 'message',
          senderId: 'user:x',
          senderName: 'Ana',
          isLocal: false,
          text: 'call hello',
          at: 1_700_000_000_000,
        },
      ],
      unread: 0,
      chatClosed: false,
      ownerIdentity: null,
      meetingStartedAt: null,
      subtitlesOn: [],
    };
    const chat: CallChat = {
      subscribe: () => () => undefined,
      getSnapshot: () => snapshot,
      send: async () => undefined,
      setOpen: () => undefined,
      setSubtitlesOn: () => undefined,
    };
    render(<ChatPanel chat={chat} />);
    fireEvent.contextMenu(screen.getByText('call hello'));
    expect(
      within(menuOf())
        .getAllByRole('menuitem')
        .map((i) => i.textContent),
    ).toEqual(['Copy']);
    fireEvent.click(item('Copy'));
    expect(copied).toHaveBeenCalledWith('call hello');
  });
});
