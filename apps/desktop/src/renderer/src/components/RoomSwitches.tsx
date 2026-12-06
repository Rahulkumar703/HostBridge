import { useEffect, useState, useSyncExternalStore } from 'react';
import type { RoomsApi } from '../api/roomsClient';
import type { ChatSource } from './chatSource';
import { Toggle } from './ui/Toggle';

const noopSubscribe = () => () => undefined;

interface RoomSwitchesProps {
  code: string;
  rooms: RoomsApi;
  getAccessToken(): Promise<string | null>;
  /** When given, the "Close chat" switch follows the chat's own state (it changes for everyone). */
  chat?: ChatSource;
}

/** The owner's two room switches: Lock room and Close chat. Optimistic, with rollback and a plain error. */
export function RoomSwitches({ code, rooms, getAccessToken, chat }: RoomSwitchesProps) {
  const [locked, setLocked] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState(false);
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
    setError(false);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('signed out');
      await call(token);
    } catch {
      set(previous);
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="row-glass grid gap-1 rounded-field px-2.5 py-1">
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
      {error && (
        <p role="alert" className="alert-glass alert-glass-warn px-3 py-2 text-xs">
          Could not change that. Check your connection, then try again.
        </p>
      )}
    </div>
  );
}
