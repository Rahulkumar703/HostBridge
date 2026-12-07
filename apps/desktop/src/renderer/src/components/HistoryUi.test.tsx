// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ANSWER_SETTINGS, DEFAULT_SUBTITLE_PREFS } from '@hostbridge/shared';
import type { HistoryEntry, SubtitlePrefs } from '@hostbridge/shared';
import RoomHistory from './RoomHistory';
import { SubtitleHistoryToggles, AutoCopyAnswersToggle } from './SubtitlePrefToggles';
import { AnswerSettingsPanel } from './AnswerSettingsPanel';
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
  it('lists entries, marks answers, and searches', async () => {
    render(<RoomHistory code="ABCDEFGH" api={historyApi()} />);
    await screen.findByText('Hello everyone');
    expect(document.querySelector('[data-kind="answer"]')?.textContent).toContain('How to scale?');
    fireEvent.change(screen.getByLabelText('Search history'), { target: { value: 'queue' } });
    expect(screen.queryByText('Hello everyone')).toBeNull();
    expect(screen.getByText('Use a queue')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search history'), { target: { value: 'zzz' } });
    expect(screen.getByText('No matches.')).toBeTruthy();
  });

  it('copies all and exports, with an unencrypted note', async () => {
    const api = historyApi();
    render(<RoomHistory code="ABCDEFGH" api={api} />);
    await screen.findByText('Hello everyone');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy all' })));
    expect(api.copy).toHaveBeenCalledWith('ABCDEFGH');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Export .txt' })));
    expect(api.exportTxt).toHaveBeenCalledWith('ABCDEFGH');
    expect(screen.getByText(/not encrypted/)).toBeTruthy();
  });

  it('deletes only after confirming, then shows the empty state', async () => {
    const api = historyApi(entries, { saveHistory: true });
    render(<RoomHistory code="ABCDEFGH" api={api} />);
    await screen.findByText('Hello everyone');
    fireEvent.click(screen.getByRole('button', { name: 'Delete history' }));
    expect(api.delete).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' })));
    expect(api.delete).toHaveBeenCalledWith('ABCDEFGH');
    expect(screen.getByText('Nothing saved yet')).toBeTruthy();
  });

  it('shows a hint when empty and saving is off, and an alert on failure', async () => {
    render(<RoomHistory code="ABCDEFGH" api={historyApi([])} />);
    expect((await screen.findByText(/Nothing saved yet\./)).textContent).toContain('Settings');
    cleanup();
    const api = historyApi();
    api.get.mockRejectedValue(new Error('x'));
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

  it('saving history needs the notice; confirm sends both flags together', async () => {
    const api = historyApi();
    render(<SubtitleHistoryToggles api={api} />);
    fireEvent.click(
      await screen.findByRole('switch', { name: 'Save subtitle and answer history on this PC' }),
    );
    expect(api.setSubtitlePrefs).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog').textContent).toContain('24 hours');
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

  it('auto copy answers saves at once', async () => {
    const api = historyApi();
    render(<AutoCopyAnswersToggle api={api} />);
    const sw = await screen.findByRole('switch', { name: 'Auto copy answers' });
    await act(async () => fireEvent.click(sw));
    expect(api.setSubtitlePrefs).toHaveBeenCalledWith({
      ...DEFAULT_SUBTITLE_PREFS,
      autoCopyAnswers: true,
    });
  });
});

describe('answer automatically', () => {
  it('shows the mode choice only when on', async () => {
    const api = (autoAnswer: boolean) => ({
      getSettings: vi.fn(async () => ({ ...DEFAULT_ANSWER_SETTINGS, autoAnswer })),
      setSettings: vi.fn(async () => undefined),
      getContextLengths: vi.fn(async () => ({
        introduction: 0,
        resume: 0,
        project: 0,
        instructions: 0,
      })),
      setContext: vi.fn(async () => undefined),
    });
    const off = api(false);
    render(<AnswerSettingsPanel api={off} />);
    const toggle = await screen.findByRole('switch', { name: 'Answer automatically' });
    expect(screen.queryByRole('tablist', { name: 'Answer mode' })).toBeNull();
    await act(async () => fireEvent.click(toggle));
    expect(off.setSettings).toHaveBeenCalledWith(
      expect.objectContaining({ autoAnswer: true }),
      expect.any(Boolean),
    );
    cleanup();
    render(<AnswerSettingsPanel api={api(true)} />);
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
