// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ANSWER_SETTINGS, DEFAULT_SUBTITLE_PREFS } from '@hostbridge/shared';
import type { HistoryEntry, HistorySessionSummary, SubtitlePrefs } from '@hostbridge/shared';
import RoomHistory from './RoomHistory';
import { meetingLabel } from './HistoryDialog';
import { SubtitleHistoryToggles } from './SubtitlePrefToggles';
import { AiSettings } from './AiSettings';
import { MyRooms } from './MyRooms';
import type { RoomsApi } from '../api/roomsClient';

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'hostbridge');
});

const entries: HistoryEntry[] = [
  { t: 1_700_000_000_000, kind: 'line', who: 'Asha', src: 'mic', text: 'Hello everyone' },
  {
    t: 1_700_000_060_000,
    kind: 'answer',
    who: 'Answer',
    src: 'mic',
    text: 'Use a queue',
    q: 'How to scale?',
  },
];

function historyApi(list: HistoryEntry[] = entries, prefs: Partial<SubtitlePrefs> = {}) {
  let current: SubtitlePrefs = { ...DEFAULT_SUBTITLE_PREFS, ...prefs };
  return {
    get: vi.fn(async () => list),
    sessions: vi.fn(async () => [] as HistorySessionSummary[]),
    copy: vi.fn(async () => ({ count: list.length })),
    exportTxt: vi.fn(async () => ({ saved: true, count: list.length })),
    delete: vi.fn(async () => undefined),
    prune: vi.fn(async () => undefined),
    deleteAll: vi.fn(async () => undefined),
    getSubtitlePrefs: vi.fn(async () => current),
    setSubtitlePrefs: vi.fn(async (next: SubtitlePrefs) => (current = next)),
    append: vi.fn(async () => undefined),
    summary: vi.fn(async () => ({ count: 0, bytes: 0, oldest: null, newest: null })),
  };
}

describe('RoomHistory', () => {
  const meetings = [
    { session: 'new', start: 1_700_100_000_000, end: 1_700_100_600_000, count: 3, answers: 1 },
    { session: 'old', start: 1_700_000_000_000, end: 1_700_000_060_000, count: 2, answers: 1 },
  ];
  const withSessions = () => {
    const api = historyApi();
    api.sessions.mockResolvedValue(meetings);
    return api;
  };
  const openFirst = async (api: ReturnType<typeof historyApi>) => {
    render(<RoomHistory code="ABCDEFGH" api={api} />);
    const rows = await screen.findAllByRole('button', { name: /lines? ·/ });
    fireEvent.click(rows[0]!);
    return screen.findByRole('dialog');
  };

  it('lists meetings newest first with labels and summaries', async () => {
    render(<RoomHistory code="ABCDEFGH" api={withSessions()} />);
    const rows = await screen.findAllByRole('button', { name: /lines? ·/ });
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain(meetingLabel(meetings[0]!.start));
    expect(rows[0]!.textContent).toContain('2 lines');
    expect(rows[0]!.textContent).toContain('1 answer');
    expect(rows[1]!.textContent).toContain(meetingLabel(meetings[1]!.start));
  });

  it('opens a meeting, shows lines and answers, and searches', async () => {
    const api = withSessions();
    const dialog = await openFirst(api);
    expect(api.get).toHaveBeenCalledWith('ABCDEFGH', 'new');
    await screen.findByText('Hello everyone');
    expect(dialog.querySelector('[data-kind="answer"]')?.textContent).toContain('How to scale?');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'queue' } });
    expect(screen.queryByText('Hello everyone')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
    expect(screen.getByText('No matches.')).toBeTruthy();
  });

  it('copies and exports one meeting, with an unencrypted note', async () => {
    const api = withSessions();
    await openFirst(api);
    await screen.findByText('Hello everyone');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy all' })));
    expect(api.copy).toHaveBeenCalledWith('ABCDEFGH', 'new');
    expect(screen.getByText('Copied 2 entries.')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Export .txt' })));
    expect(api.exportTxt).toHaveBeenCalledWith('ABCDEFGH', 'new');
    expect(screen.getByText(/not encrypted/)).toBeTruthy();
  });

  it('deletes one meeting after confirming, closes the popup and updates the list', async () => {
    const api = withSessions();
    await openFirst(api);
    await screen.findByText('Hello everyone');
    fireEvent.click(screen.getByRole('button', { name: 'Delete this meeting' }));
    expect(api.delete).not.toHaveBeenCalled();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Yes, delete this meeting' })),
    );
    expect(api.delete).toHaveBeenCalledWith('ABCDEFGH', 'new');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByRole('button', { name: /lines? ·/ })).toHaveLength(1);
  });

  it('deletes all history only after confirming, then shows the empty state', async () => {
    const api = withSessions();
    api.getSubtitlePrefs.mockResolvedValue({ ...DEFAULT_SUBTITLE_PREFS, saveHistory: true });
    render(<RoomHistory code="ABCDEFGH" api={api} />);
    await screen.findAllByRole('button', { name: /lines? ·/ });
    fireEvent.click(screen.getByRole('button', { name: 'Delete all history' }));
    expect(api.delete).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' })));
    expect(api.delete).toHaveBeenCalledWith('ABCDEFGH');
    expect(screen.getByText('Nothing saved yet')).toBeTruthy();
  });

  it('shows a hint when empty and saving is off, and an alert on failure', async () => {
    render(<RoomHistory code="ABCDEFGH" api={historyApi()} />);
    expect((await screen.findByText(/Nothing saved yet\./)).textContent).toContain('Settings');
    cleanup();
    const api = historyApi();
    api.sessions.mockRejectedValue(new Error('x'));
    render(<RoomHistory code="ABCDEFGH" api={api} />);
    expect((await screen.findByRole('alert')).textContent).toContain('Could not load');
  });
});

describe('subtitle preference toggles', () => {
  it('auto copy lines saves at once', async () => {
    const api = historyApi();
    render(<SubtitleHistoryToggles api={api} />);
    const sw = await screen.findByRole('switch', { name: 'Auto copy finished lines' });
    await act(async () => fireEvent.click(sw));
    expect(api.setSubtitlePrefs).toHaveBeenCalledWith({
      ...DEFAULT_SUBTITLE_PREFS,
      autoCopyLines: true,
    });
  });

  it('my voice and my computer sound are off by default and save separately', async () => {
    const api = historyApi();
    render(<SubtitleHistoryToggles api={api} />);
    const voice = await screen.findByRole('switch', { name: 'Subtitle my own voice' });
    const sound = screen.getByRole('switch', { name: 'Subtitle my computer sound' });
    expect(voice.getAttribute('aria-checked')).toBe('false');
    expect(sound.getAttribute('aria-checked')).toBe('false');
    await act(async () => fireEvent.click(sound));
    expect(api.setSubtitlePrefs).toHaveBeenCalledWith({
      ...DEFAULT_SUBTITLE_PREFS,
      subtitleMySound: true,
    });
    await act(async () => fireEvent.click(voice));
    expect(api.setSubtitlePrefs).toHaveBeenLastCalledWith({
      ...DEFAULT_SUBTITLE_PREFS,
      subtitleMySound: true,
      subtitleMyVoice: true,
    });
  });

  it('saving history needs the notice; confirm sends both flags together', async () => {
    const api = historyApi();
    render(<SubtitleHistoryToggles api={api} />);
    fireEvent.click(
      await screen.findByRole('switch', { name: 'Save subtitle and answer history on this PC' }),
    );
    expect(api.setSubtitlePrefs).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog').textContent).toContain('24 hours');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Turn on' })));
    expect(api.setSubtitlePrefs).toHaveBeenCalledWith({
      ...DEFAULT_SUBTITLE_PREFS,
      saveHistory: true,
      historyNoticeAccepted: true,
    });
  });

  it('turning history off asks about deleting it', async () => {
    const api = historyApi(entries, { saveHistory: true, historyNoticeAccepted: true });
    render(<SubtitleHistoryToggles api={api} />);
    fireEvent.click(
      await screen.findByRole('switch', { name: 'Save subtitle and answer history on this PC' }),
    );
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Delete it' })));
    expect(api.setSubtitlePrefs).toHaveBeenCalledWith(
      expect.objectContaining({ saveHistory: false }),
    );
    expect(api.deleteAll).toHaveBeenCalled();
  });
});

describe('answer automatically', () => {
  it('shows the mode choice only when on', async () => {
    const api = (autoAnswer: boolean) => ({
      getSettings: vi.fn(async () => ({ ...DEFAULT_ANSWER_SETTINGS, autoAnswer })),
      setSettings: vi.fn(async () => undefined),
      getKeys: vi.fn(async () => []),
      addKey: vi.fn(async () => undefined),
      removeKey: vi.fn(async () => undefined),
      enableKey: vi.fn(async () => undefined),
      renameKey: vi.fn(async () => undefined),
      moveKey: vi.fn(async () => undefined),
      recheckKeys: vi.fn(async () => undefined),
    });
    const off = api(false);
    render(<AiSettings api={off} />);
    const toggle = await screen.findByRole('switch', { name: 'Answer automatically' });
    expect(screen.queryByRole('tablist', { name: 'Answer mode' })).toBeNull();
    await act(async () => fireEvent.click(toggle));
    expect(off.setSettings).toHaveBeenCalledWith(
      expect.objectContaining({ autoAnswer: true }),
      expect.any(Boolean),
    );
    cleanup();
    render(<AiSettings api={api(true)} />);
    await screen.findByRole('switch', { name: 'Answer automatically' });
    expect(screen.getByRole('tablist', { name: 'Answer mode' })).toBeTruthy();
  });
});

describe('My rooms history cleanup', () => {
  const room = { code: 'ABCDEFGH', expiresAt: new Date(Date.now() + 3_600_000).toISOString() };
  function setup(listMyRooms: () => Promise<unknown>) {
    const history = historyApi();
    (window as unknown as { hostbridge: unknown }).hostbridge = { history };
    const rooms = {
      listMyRooms: vi.fn(listMyRooms),
      endRoom: vi.fn(async () => undefined),
    } as unknown as RoomsApi;
    render(
      <MyRooms
        rooms={rooms}
        getAccessToken={async () => 't'}
        currentCode={null}
        onJoin={() => undefined}
        onEndedCurrent={() => undefined}
      />,
    );
    return { history, rooms };
  }

  it('prunes with the live codes after a successful refresh', async () => {
    const { history } = setup(async () => [room]);
    await screen.findByLabelText(/End room/);
    expect(history.prune).toHaveBeenCalledWith([room.code]);
  });

  it('does not prune after a failed refresh', async () => {
    const { history } = setup(async () => {
      throw new Error('down');
    });
    await screen.findByRole('alert');
    expect(history.prune).not.toHaveBeenCalled();
  });

  it('ending a room deletes its history', async () => {
    const { history } = setup(async () => [room]);
    fireEvent.click(await screen.findByLabelText(/End room/));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Yes, end/ })));
    expect(history.delete).toHaveBeenCalledWith(room.code);
  });
});
