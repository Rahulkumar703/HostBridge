// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomsApi } from '../api/roomsClient';
import { CallSidebar } from './CallSidebar';
import { ManagePeople } from './ManagePeople';
import { RoomSwitches } from './RoomSwitches';

afterEach(cleanup);

const guest = 'guest:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

function fakeRooms(): RoomsApi {
  return {
    getRoom: vi.fn(() =>
      Promise.resolve({
        locked: false,
        chatClosed: false,
        participants: [
          { identity: 'user:11111111-1111-1111-1111-111111111111', name: 'Host' },
          { identity: guest, name: 'Asha' },
        ],
      }),
    ),
    setMicrophoneAllowed: vi.fn(() => Promise.resolve()),
    setCameraAllowed: vi.fn(() => Promise.resolve()),
    removeParticipant: vi.fn(() => Promise.resolve()),
  } as unknown as RoomsApi;
}

const token = () => Promise.resolve('t');

describe('ManagePeople', () => {
  it('turns microphones off for everyone, then allows them again', async () => {
    const rooms = fakeRooms();
    render(<ManagePeople code="ABCD-EFGH" rooms={rooms} getAccessToken={token} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off mics' }));
    await waitFor(() =>
      expect(rooms.setMicrophoneAllowed).toHaveBeenCalledWith('ABCD-EFGH', false, 't'),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Allow mics' }));
    await waitFor(() =>
      expect(rooms.setMicrophoneAllowed).toHaveBeenLastCalledWith('ABCD-EFGH', true, 't'),
    );
    expect(screen.queryByRole('button', { name: 'Mute all' })).toBeNull();
  });

  it('turns one microphone off and back on', async () => {
    const rooms = fakeRooms();
    render(<ManagePeople code="ABCD-EFGH" rooms={rooms} getAccessToken={token} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off microphone for Asha' }));
    await waitFor(() =>
      expect(rooms.setMicrophoneAllowed).toHaveBeenCalledWith('ABCD-EFGH', false, 't', guest),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Allow microphone for Asha' }));
    await waitFor(() =>
      expect(rooms.setMicrophoneAllowed).toHaveBeenLastCalledWith('ABCD-EFGH', true, 't', guest),
    );
  });

  it('turns one camera off and hides the host row', async () => {
    const rooms = fakeRooms();
    render(
      <ManagePeople
        code="ABCD-EFGH"
        rooms={rooms}
        getAccessToken={token}
        selfIdentity="user:11111111-1111-1111-1111-111111111111"
      />,
    );
    expect(screen.queryByText('Host')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off camera for Asha' }));
    await waitFor(() =>
      expect(rooms.setCameraAllowed).toHaveBeenCalledWith('ABCD-EFGH', false, 't', guest),
    );
  });

  it('removes only after confirming in a popup, and Cancel keeps the person', async () => {
    const rooms = fakeRooms();
    render(<ManagePeople code="ABCD-EFGH" rooms={rooms} getAccessToken={token} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Asha from the room' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Remove Asha from the room?' });
    expect(dialog).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(rooms.removeParticipant).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Asha from the room' }));
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Asha from the room' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }),
    );
    await waitFor(() =>
      expect(rooms.removeParticipant).toHaveBeenCalledWith('ABCD-EFGH', guest, 't'),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Admin tab design', () => {
  function switchesRooms() {
    return {
      ...fakeRooms(),
      setRoomLocked: vi.fn(() => Promise.resolve()),
      setChatClosed: vi.fn(() => Promise.resolve()),
    } as unknown as RoomsApi & {
      setRoomLocked: ReturnType<typeof vi.fn>;
      setChatClosed: ReturnType<typeof vi.fn>;
      setMicrophoneAllowed: ReturnType<typeof vi.fn>;
      setCameraAllowed: ReturnType<typeof vi.fn>;
    };
  }

  it('shows everything as it was left in an earlier call', async () => {
    const rooms = {
      ...switchesRooms(),
      getRoom: vi.fn(() =>
        Promise.resolve({
          locked: true,
          chatClosed: true,
          micsOff: true,
          camerasOff: false,
          participants: [{ identity: guest, name: 'Asha', micOff: false, cameraOff: true }],
        }),
      ),
    } as unknown as RoomsApi;
    render(<RoomSwitches code="ABCD-EFGH" rooms={rooms} getAccessToken={token} />);
    const pressed = (name: string) =>
      screen.getByRole('button', { name }).getAttribute('aria-pressed');
    expect(await screen.findByRole('button', { name: 'Allow mics' })).toBeTruthy();
    expect([pressed('Lock room'), pressed('Lock chat')]).toEqual(['true', 'true']);
    expect(pressed('Turn off cameras')).toBe('false');
    // One person can differ from the room.
    expect(screen.getByRole('button', { name: 'Turn off microphone for Asha' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Allow camera for Asha' })).toBeTruthy();
    expect(rooms.getRoom).toHaveBeenCalledTimes(1);
  });

  it('shows four tiles in order and each calls the right API', async () => {
    const rooms = switchesRooms();
    render(<RoomSwitches code="ABCD-EFGH" rooms={rooms} getAccessToken={token} />);
    const tiles = await screen.findAllByRole('button', { pressed: false });
    expect(tiles.slice(0, 4).map((t) => t.getAttribute('aria-label'))).toEqual([
      'Lock room',
      'Lock chat',
      'Turn off mics',
      'Turn off cameras',
    ]);
    fireEvent.click(tiles[0]!);
    await waitFor(() => expect(rooms.setRoomLocked).toHaveBeenCalledWith('ABCD-EFGH', true, 't'));
    expect((await screen.findByRole('button', { name: 'Lock room' })).textContent).toContain(
      'Locked',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lock chat' }));
    await waitFor(() => expect(rooms.setChatClosed).toHaveBeenCalledWith('ABCD-EFGH', true, 't'));
    fireEvent.click(screen.getByRole('button', { name: 'Turn off mics' }));
    await waitFor(() =>
      expect(rooms.setMicrophoneAllowed).toHaveBeenCalledWith('ABCD-EFGH', false, 't'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Turn off cameras' }));
    await waitFor(() =>
      expect(rooms.setCameraAllowed).toHaveBeenCalledWith('ABCD-EFGH', false, 't'),
    );
  });

  it('shows an uppercased initial, and keeps all three actions for a long unbreakable name', async () => {
    const long = 'hostbridge://join/FWA94M7JMD';
    const rooms = {
      ...fakeRooms(),
      getRoom: vi.fn(() =>
        Promise.resolve({
          locked: false,
          chatClosed: false,
          participants: [
            { identity: guest, name: 'asha' },
            { identity: 'guest:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', name: long },
          ],
        }),
      ),
    } as unknown as RoomsApi;
    render(<ManagePeople code="ABCD-EFGH" rooms={rooms} getAccessToken={token} />);
    await screen.findByRole('button', { name: 'Remove asha from the room' });
    expect(screen.getByText('A')).toBeTruthy();
    expect(screen.getByText(long).className).toContain('truncate');
    for (const label of [
      `Turn off microphone for ${long}`,
      `Turn off camera for ${long}`,
      `Remove ${long} from the room`,
    ]) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
  });
});

describe('CallSidebar', () => {
  const chat = { subscribe: () => () => undefined, getSnapshot: () => ({ unread: 0 }) };

  it('has no Manage button or host panel, for host or guest', () => {
    render(
      <CallSidebar
        tab="people"
        chat={chat as never}
        people={<p>names</p>}
        roomCode={null}
        isOwner
      />,
    );
    expect(screen.queryByRole('button', { name: 'Manage' })).toBeNull();
    expect(screen.getByText('names')).toBeTruthy();
  });
});
