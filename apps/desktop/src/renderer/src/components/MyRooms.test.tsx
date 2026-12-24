// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { MyRoom } from '@hostbridge/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomsApi } from '../api/roomsClient';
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
