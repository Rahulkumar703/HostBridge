import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import type { RoomsApi } from '../api/roomsClient';
import type { ChatSource } from './chatSource';

const noopSubscribe = () => () => undefined;

interface SwitchProps {
  label: string;
  help: string;
  checked: boolean;
  disabled: boolean;
  onChange(next: boolean): void;
}

function Switch({ label, help, checked, disabled, onChange }: SwitchProps) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <p id={`${id}-label`} className="text-sm font-medium">
          {label}
        </p>
        <p id={`${id}-help`} className="text-xs text-muted">
          {help}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-help`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`mt-0.5 flex h-6 shrink-0 items-center gap-1 rounded-full border px-1.5 text-xs font-semibold transition disabled:opacity-50 ${
          checked
            ? 'border-transparent bg-accent text-accent-ink'
            : 'border-line bg-surface-2 text-muted'
        }`}
      >
        {checked ? 'On' : 'Off'}
      </button>
    </div>
  );
}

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
    <div className="grid gap-2 rounded-field border border-line bg-surface p-2.5">
      <Switch
        label="Lock room"
        help="Nobody new can join, except you."
        checked={locked}
        disabled={busy}
        onChange={(next) =>
          void change(next, setLocked, locked, (token) => rooms.setRoomLocked(code, next, token))
        }
      />
      <Switch
        label="Close chat"
        help="Only you can send messages."
        checked={closed}
        disabled={busy}
        onChange={(next) =>
          void change(next, setClosed, closed, (token) => rooms.setChatClosed(code, next, token))
        }
      />
      {error && (
        <p role="alert" className="text-xs text-warn">
          Could not change that. Check your connection, then try again.
        </p>
      )}
    </div>
  );
}
