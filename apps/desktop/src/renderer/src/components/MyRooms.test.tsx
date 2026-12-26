// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { MyRoom } from '@hostbridge/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomsApi } from '../api/roomsClient';
import type { DmStoreApi } from '../messaging/dmStore';
import { JOIN_REFRESH_DELAY_MS, MyRooms } from './MyRooms';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const HOUR = 3_600_000;
const CODE = 'abcdefghjk';

function room(hoursLeft: number): MyRoom {
  return {
    code: CODE,
    expiresAt: new Date(Date.now() + hoursLeft * HOUR).toISOString(),
    createdAt: new Date().toISOString(),
  };
}

function setup(currentCode: string | null, answers: MyRoom[][]) {
  const listMyRooms = vi.fn(async () => answers.shift() ?? []);
  const rooms = { listMyRooms } as unknown as RoomsApi;
  render(
    <MyRooms
      rooms={rooms}
      getAccessToken={async () => 'token'}
      currentCode={currentCode}
      onJoin={() => undefined}
      onEndedCurrent={() => undefined}
    />,
  );
  return listMyRooms;
}

describe('MyRooms end time', () => {
  it('shows the later end time when the window comes back after the owner joined', async () => {
    setup(null, [[room(4)], [room(24)]]);
    expect(await screen.findByText('Expires in 4 h')).toBeTruthy();
    fireEvent.focus(window);
    expect(await screen.findByText('Expires in 24 h')).toBeTruthy();
  });

  it('reads the end time again a moment after joining a room', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const listMyRooms = setup(CODE, [[room(4)], [room(24)]]);
    expect(await screen.findByText(/Expires in 4 h/)).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(JOIN_REFRESH_DELAY_MS);
    });
    expect(listMyRooms).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(/Expires in 24 h/)).toBeTruthy();
  });
});

describe('MyRooms rows', () => {
  it.each([null, CODE])('has no owner controls, also for the room you are in (%s)', async (at) => {
    setup(at, [[room(4)]]);
    expect(await screen.findByRole('button', { name: /^End room/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'History' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Controls|Lock|Remove/ })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryAllByRole('button', { name: /^Join room/ })).toHaveLength(at ? 0 : 1);
  });

  it('takes an ended room off the recent rooms of the start screen', async () => {
    const endRoom = vi.fn(async () => undefined);
    const loadRecentRooms = vi.fn(async () => undefined);
    render(
      <MyRooms
        rooms={
          {
            listMyRooms: vi.fn(async () => (endRoom.mock.calls.length ? [] : [room(4)])),
            endRoom,
          } as unknown as RoomsApi
        }
        getAccessToken={async () => 'token'}
        currentCode={null}
        onJoin={() => undefined}
        onEndedCurrent={() => undefined}
        dm={{ loadRecentRooms } as unknown as DmStoreApi}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: /^End room/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Yes, end/ }));
    expect(await screen.findByText('You have no open rooms.')).toBeTruthy();
    expect(loadRecentRooms).toHaveBeenCalledTimes(1);
  });
});
