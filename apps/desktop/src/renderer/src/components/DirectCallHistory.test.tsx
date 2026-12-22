// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatSource } from './chatSource';
import { ChatPanel } from './ChatPanel';
import { HistoryCodeContext } from '../hooks/historyCodeContext';
import { useHistoryRecorder } from '../hooks/useHistoryRecorder';
import { directCallCodes } from '../messaging/directCall';
import { pruneRoomHistory, setDirectCallCodes } from './historyCleanup';

afterEach(() => {
  cleanup();
  setDirectCallCodes([]);
  Reflect.deleteProperty(window, 'hostbridge');
});

const SNAP = { items: [], chatClosed: false, ownerIdentity: null, saving: undefined, note: null };
const chat = {
  subscribe: () => () => undefined,
  getSnapshot: () => SNAP,
  setOpen: () => undefined,
  send: async () => undefined,
} as unknown as ChatSource;

const invite = (code: string) => ({ kind: 'call_invite', roomCode: code });
const state = {
  conversations: [
    { kind: 'direct', id: 'd1', peer: { id: 'p', displayName: 'Pat' } },
    { kind: 'room', id: 'g1', code: 'GGGGGGGGGG', title: 't', members: [] },
  ],
  messages: {
    d1: [invite('RERWSNVQ5B'), { kind: 'text', roomCode: null }],
    g1: [invite('GGGGGGGGGG')],
  },
} as never;

describe('direct-call history (ADR-0021 amendment)', () => {
  it('knows only rooms of direct-chat invitations, not group chats or typed codes', () => {
    expect(directCallCodes(state)).toEqual(['RERWSNVQ5B']);
  });

  it('records for the caller and for the callee once a code is given, and not without one', () => {
    const append = vi.fn(async () => undefined);
    const line = { id: 1, sourceId: 'mic:bob', text: 'Hi.', final: true, color: 0 };
    const run = (code: string | null) =>
      renderHook(() =>
        useHistoryRecorder({
          api: { append },
          record: true,
          code,
          lines: [line],
          answers: [],
          nameOf: () => 'Bob',
          isOwnVoice: () => false,
        }),
      );
    run(null).unmount(); // typed-code non-owner: no history code, nothing saved
    expect(append).not.toHaveBeenCalled();
    run('RERWSNVQ5B').unmount(); // caller or callee: lines already on screen are kept, not lost
    expect(append).toHaveBeenCalledTimes(1);
    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'RERWSNVQ5B',
        entries: [expect.objectContaining({ text: 'Hi.' })],
      }),
    );
  });

  it('prune keeps the history of direct-call rooms that are not in My rooms', async () => {
    const prune = vi.fn(async () => undefined);
    Object.defineProperty(window, 'hostbridge', {
      configurable: true,
      value: { history: { prune } },
    });
    setDirectCallCodes(['RERWSNVQ5B']);
    await pruneRoomHistory(['AAAAAAAAAA']);
    expect(prune).toHaveBeenCalledWith(['AAAAAAAAAA', 'RERWSNVQ5B']);
    setDirectCallCodes([]);
    await pruneRoomHistory(['AAAAAAAAAA']);
    expect(prune).toHaveBeenLastCalledWith(['AAAAAAAAAA']);
  });

  it('offers Attach > Saved subtitles to a non-owner callee through the context', async () => {
    const history = { sessions: vi.fn(async () => []), get: vi.fn() };
    Object.defineProperty(window, 'hostbridge', { configurable: true, value: { history } });
    render(
      <HistoryCodeContext.Provider value="RERWSNVQ5B">
        <ChatPanel chat={chat} />
      </HistoryCodeContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Attach' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Subtitles' }));
    await screen.findByText(/Nothing saved yet/);
    expect(history.sessions).toHaveBeenCalledWith('RERWSNVQ5B');
  });

  it('keeps the Attach button without a history code and explains there is nothing to share', () => {
    render(<ChatPanel chat={chat} />);
    fireEvent.click(screen.getByRole('button', { name: 'Attach' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Subtitles' }));
    expect(screen.getByText(/Nothing saved/)).toBeTruthy();
  });
});
