import { useEffect, useState, useSyncExternalStore } from 'react';
import type { RoomsApi } from '../api/roomsClient';
import type { ChatSource } from './chatSource';
import { hostActionMessage } from './hostErrors';
import { ManagePeople } from './ManagePeople';
import { ChatIcon, LockIcon } from './Icons';
import { RoomTile } from './RoomTile';
import { Toggle } from './ui/Toggle';

const noopSubscribe = () => () => undefined;

interface RoomSwitchesProps {
  code: string;
  rooms: RoomsApi;
  getAccessToken(): Promise<string | null>;
  /** When given, the "Close chat" switch follows the chat's own state (it changes for everyone). */
  chat?: ChatSource;
  /** Also show mute, camera and per-person host actions (the room settings panel). Default on. */
  people?: boolean;
  /** The host's own identity, left out of the people list. */
  selfIdentity?: string;
}

/** The owner's room switches (Lock room, Close chat) and, in the call, the people actions. Optimistic, with rollback and a plain error. */
export function RoomSwitches({
  code,
  rooms,
  getAccessToken,
  chat,
  people = true,
  selfIdentity,
}: RoomSwitchesProps) {
  const [locked, setLocked] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fromChat = useSyncExternalStore(chat?.subscribe ?? noopSubscribe, () =>
    chat ? chat.getSnapshot().chatClosed : undefined,
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const state = await rooms.getRoomState(code, token);
        if (cancelled) return;
        setLocked(state.locked);
        setClosed(state.chatClosed);
      } catch {
        // the switches start Off; a change shows an error if the service is unreachable
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code, rooms, getAccessToken]);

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
  if (people) {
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
        leadTiles={tiles}
        notice={alert}
      />
    );
  }
  return (
    <div className="row-glass grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 rounded-field px-2.5 py-1">
      <Toggle
        label="Lock room"
        description="Nobody new can join, except you."
        checked={locked}
        disabled={busy}
        onChange={(next) =>
          void change(next, setLocked, locked, (token) => rooms.setRoomLocked(code, next, token))
        }
      />
      <Toggle
        label="Close chat"
        description="Only you can send messages."
        checked={closed}
        disabled={busy}
        onChange={(next) =>
          void change(next, setClosed, closed, (token) => rooms.setChatClosed(code, next, token))
        }
      />
      {alert}
    </div>
  );
}
