import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { ParticipantsResponse } from '@hostbridge/shared';
import type { RoomsApi } from '../api/roomsClient';
import type { ChatSource } from './chatSource';
import { hostActionMessage } from './hostErrors';
import { ManagePeople } from './ManagePeople';
import { ChatIcon, LockIcon } from './Icons';
import { RoomTile } from './RoomTile';

const noopSubscribe = () => () => undefined;

interface RoomSwitchesProps {
  code: string;
  rooms: RoomsApi;
  getAccessToken(): Promise<string | null>;
  /** When given, the "Lock chat" switch follows the chat's own state (it changes for everyone). */
  chat?: ChatSource;
  /** The host's own identity, left out of the people list. */
  selfIdentity?: string;
}

/**
 * The owner's controls of the call: Lock room, Lock chat and the people actions. Optimistic, with
 * rollback and a plain error. The server keeps every choice, so they show as they were left (ADR-0035).
 */
export function RoomSwitches({
  code,
  rooms,
  getAccessToken,
  chat,
  selfIdentity,
}: RoomSwitchesProps) {
  const [locked, setLocked] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fromChat = useSyncExternalStore(chat?.subscribe ?? noopSubscribe, () =>
    chat ? chat.getSnapshot().chatClosed : undefined,
  );

  const loaded = useCallback((room: ParticipantsResponse) => {
    setLocked(room.locked);
    setClosed(room.chatClosed);
  }, []);

  useEffect(() => {
    if (fromChat !== undefined) setClosed(fromChat);
  }, [fromChat]);

  async function change(
    next: boolean,
    set: (value: boolean) => void,
    previous: boolean,
    call: (token: string) => Promise<void>,
  ) {
    set(next); // optimistic
    setBusy(true);
    setError(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('signed out');
      await call(token);
    } catch (failure) {
      set(previous);
      setError(hostActionMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const alert = error && (
    <p role="alert" className="alert-glass alert-glass-warn px-3 py-2 text-xs">
      {error}
    </p>
  );
  const tiles = (
    <>
      <RoomTile
        icon={<LockIcon open={!locked} />}
        label="Lock room"
        state={locked ? 'Locked' : 'Open'}
        hint="Nobody new can join, except you."
        pressed={locked}
        disabled={busy}
        onClick={() =>
          void change(!locked, setLocked, locked, (token) =>
            rooms.setRoomLocked(code, !locked, token),
          )
        }
      />
      <RoomTile
        icon={<ChatIcon />}
        label="Lock chat"
        state={closed ? 'Closed' : 'Open'}
        hint="Only you can send messages."
        pressed={closed}
        disabled={busy}
        onClick={() =>
          void change(!closed, setClosed, closed, (token) =>
            rooms.setChatClosed(code, !closed, token),
          )
        }
      />
    </>
  );
  return (
    <ManagePeople
      code={code}
      rooms={rooms}
      getAccessToken={getAccessToken}
      selfIdentity={selfIdentity}
      onLoaded={loaded}
      leadTiles={tiles}
      notice={alert}
    />
  );
}
