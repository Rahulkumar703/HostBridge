// @vitest-environment jsdom
import type { SubtitleCard } from '@hostbridge/shared';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HistoryEntry, HistorySessionSummary } from '@hostbridge/shared';
import { DmStore } from '../messaging/dmStore';
import { ME, conv, fakeApi, type FakeMessagingApi } from '../messaging/fixtures';
import { ShareStoreProvider, ShareSubtitlesDialog } from './ShareSubtitlesDialog';
import RoomHistory from './RoomHistory';
import { meetingLabel } from './MeetingPreview';

const ENTRIES: HistoryEntry[] = [
  { t: 1, kind: 'line', who: 'Ann', src: 'mic', text: 'What is DNS?' },
  { t: 2, kind: 'answer', who: 'AI', src: 'mic', text: 'A phone book.', q: 'What is DNS?' },
];
const MEETING: HistorySessionSummary = {
  session: 's1',
  start: 1_700_000_000_000,
  end: 1_700_000_600_000,
  count: 2,
  answers: 1,
};
const BOB = { id: '44444444-4444-4444-8444-444444444444', displayName: 'Bob Stone' };

afterEach(cleanup);

async function setup(api: FakeMessagingApi = fakeApi()) {
  const store = new DmStore({
    api,
    getAccessToken: async () => 't',
    refreshAccessToken: async () => 't',
    signOut: vi.fn(),
  });
  store.start(ME);
  await vi.waitFor(() => expect(store.getState().loaded).toBe(true));
  const history = { get: vi.fn(async () => ENTRIES) };
  const onClose = vi.fn();
  const onSent = vi.fn();
  render(
    <ShareSubtitlesDialog
      code="ABCDEFGHJK"
      meeting={MEETING}
      api={history}
      store={store}
      onClose={onClose}
      onSent={onSent}
      pauseMs={0}
    />,
  );
  await screen.findByText(/in 1 message/);
  return { api, store, onClose, onSent };
}

describe('ShareSubtitlesDialog', () => {
  it('shares only the spoken lines by default (Include answers is off)', async () => {
    const { api, onClose } = await setup();
    expect(
      screen.getByRole('switch', { name: 'Include answers' }).getAttribute('aria-checked'),
    ).toBe('false');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ana' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send to 1 chat' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(api.send).not.toHaveBeenCalled();
    expect(api.sendSubtitles).toHaveBeenCalledTimes(1);
    const card = api.sendSubtitles.mock.calls[0]?.[3] as SubtitleCard;
    expect(card.lines.map((l) => `${l.speaker}: ${l.text}`)).toEqual(['Ann: What is DNS?']);
  });

  it('sends the answers when Include answers is on, multi-select with chips', async () => {
    const { api, onClose, onSent } = await setup();
    fireEvent.click(screen.getByRole('switch', { name: 'Include answers' }));
    expect(
      (screen.getByRole('button', { name: 'Send to 0 chats' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ana' }));
    expect(screen.getByRole('checkbox', { name: 'Ana' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('button', { name: 'Remove Ana' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send to 1 chat' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onSent).toHaveBeenCalledWith('Sent to Ana.');
    const card = api.sendSubtitles.mock.calls[0]?.[3] as SubtitleCard;
    expect(card.lines.map((l) => `${l.speaker}: ${l.text}`)).toEqual([
      'Ann: What is DNS?',
      'Answer: A phone book.',
    ]);
  });

  it('finds a person by search, opens the chat, and sends', async () => {
    const api = fakeApi();
    api.searchUsers.mockResolvedValue([BOB]);
    const bobConv = conv({ id: '55555555-5555-4555-8555-555555555555', peer: BOB });
    api.openConversation.mockResolvedValue(bobConv);
    const { onSent } = await setup(api);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'bo' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Bob Stone' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send to 1 chat' }));
    await vi.waitFor(() => expect(onSent).toHaveBeenCalledWith('Sent to Bob Stone.'));
    expect(api.openConversation).toHaveBeenCalledWith('t', BOB.id);
    expect(api.sendSubtitles.mock.calls[0]?.[1]).toBe(bobConv.id);
  });

  it('reports which chat failed and keeps it selected', async () => {
    const api = fakeApi();
    api.searchUsers.mockResolvedValue([BOB]);
    api.openConversation.mockRejectedValue(new Error('down'));
    const { onClose, onSent } = await setup(api);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ana' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'bo' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Bob Stone' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send to 2 chats' }));
    const status = await screen.findByText(/Could not send to Bob Stone/);
    expect(status.textContent).toMatch(/Sent to Ana/);
    expect(onClose).not.toHaveBeenCalled();
    expect(onSent).not.toHaveBeenCalled();
    expect(
      (screen.getByRole('button', { name: 'Send to 1 chat' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});

describe('Share in an opened saved meeting', () => {
  const api = {
    sessions: vi.fn(async () => [MEETING]),
    get: vi.fn(async () => ENTRIES),
    copy: vi.fn(),
    exportTxt: vi.fn(),
    delete: vi.fn(),
    getSubtitlePrefs: vi.fn(async () => ({ saveHistory: true })),
  } as unknown as Parameters<typeof RoomHistory>[0]['api'];

  const openMeeting = async () => {
    fireEvent.click(await screen.findByRole('button', { name: /Has answers/ }));
    return screen.findByRole('dialog', { name: meetingLabel(MEETING.start) });
  };

  it('is an icon beside copy and download, not in the list, and opens Share subtitles', async () => {
    const store = new DmStore({
      api: fakeApi(),
      getAccessToken: async () => 't',
      refreshAccessToken: async () => 't',
      signOut: vi.fn(),
    });
    render(
      <ShareStoreProvider value={store}>
        <RoomHistory code="ABCDEFGHJK" api={api} />
      </ShareStoreProvider>,
    );
    const list = await screen.findByLabelText('Saved meetings');
    expect(within(list).queryByRole('button', { name: 'Share saved subtitles' })).toBeNull();
    const meeting = await openMeeting();
    const share = await within(meeting).findByRole('button', { name: 'Share saved subtitles' });
    await vi.waitFor(() => expect((share as HTMLButtonElement).disabled).toBe(false));
    expect(share.textContent).toBe('');
    const copy = within(meeting).getByRole('button', { name: 'Copy all' });
    const download = within(meeting).getByRole('button', { name: 'Export .txt' });
    expect(copy.parentElement).toBe(share.parentElement);
    expect(download.nextElementSibling).toBe(share);
    fireEvent.click(share);
    expect(await screen.findByRole('dialog', { name: 'Share subtitles' })).toBeTruthy();
  });

  it('closes the popup after sending and shows the result in the meeting', async () => {
    const store = new DmStore({
      api: fakeApi(),
      getAccessToken: async () => 't',
      refreshAccessToken: async () => 't',
      signOut: vi.fn(),
    });
    store.start(ME);
    await vi.waitFor(() => expect(store.getState().loaded).toBe(true));
    render(
      <ShareStoreProvider value={store}>
        <RoomHistory code="ABCDEFGHJK" api={api} />
      </ShareStoreProvider>,
    );
    const meeting = await openMeeting();
    const share = await within(meeting).findByRole('button', { name: 'Share saved subtitles' });
    await vi.waitFor(() => expect((share as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(share);
    const dialog = await screen.findByRole('dialog', { name: 'Share subtitles' });
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: 'Ana' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send to 1 chat' }));
    await vi.waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Share subtitles' })).toBeNull(),
    );
    expect(within(meeting).getByRole('status').textContent).toBe('Sent to Ana.');
  });

  it('is hidden without a chat store', async () => {
    render(<RoomHistory code="ABCDEFGHJK" api={api} />);
    const meeting = await openMeeting();
    await within(meeting).findByRole('button', { name: 'Copy all' });
    expect(within(meeting).queryByRole('button', { name: 'Share saved subtitles' })).toBeNull();
  });
});
