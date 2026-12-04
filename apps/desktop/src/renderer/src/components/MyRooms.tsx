import { formatRoomCode } from '@hostbridge/shared';
import { useCallback, useEffect, useState } from 'react';
import type { MyRoom } from '@hostbridge/shared';
import type { RoomsApi } from '../api/roomsClient';

interface MyRoomsProps {
  rooms: RoomsApi;
  getAccessToken(): Promise<string | null>;
  /** The room this person is in right now, if any. */
  currentCode: string | null;
  onJoin(code: string): void;
  /** Called after the room they are in was ended, so the call screen can close. */
  onEndedCurrent(): void;
}

function expiresText(iso: string): string {
  const minutes = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60_000));
  if (minutes >= 60) return `Expires in ${Math.round(minutes / 60)} h`;
  return `Expires in ${minutes} min`;
}

/** The rooms this account has open: join one again, or end it to free a slot. */
export function MyRooms({
  rooms,
  getAccessToken,
  currentCode,
  onJoin,
  onEndedCurrent,
}: MyRoomsProps) {
  const [list, setList] = useState<MyRoom[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      setList(await rooms.listMyRooms(token));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [getAccessToken, rooms]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function end(code: string) {
    setBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      await rooms.endRoom(code, token);
      setConfirming(null);
      if (code === currentCode) onEndedCurrent();
      await refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="My rooms" className="grid gap-4">
      <p className="text-sm text-muted">
        Rooms you created that are still open. You can have a limited number open at once.
      </p>
      {failed && (
        <p role="alert" className="text-sm text-warn">
          Could not load or change your rooms. Try again.
        </p>
      )}
      {list === null && !failed && <p className="text-muted">Loading…</p>}
      {list?.length === 0 && <p className="text-muted">You have no open rooms.</p>}
      <ul className="grid gap-3">
        {list?.map((room) => (
          <li
            key={room.code}
            className="flex flex-wrap items-center justify-between gap-3 rounded-field border border-line bg-bg p-4 shadow-inset"
          >
            <div>
              <p className="font-mono tracking-widest text-accent">{formatRoomCode(room.code)}</p>
              <p className="text-sm text-muted">
                {room.code === currentCode ? 'You are in this room · ' : ''}
                {expiresText(room.expiresAt)}
              </p>
            </div>
            {confirming === room.code ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void end(room.code)}
                  className="btn btn-danger px-4 py-2"
                >
                  Yes, end {formatRoomCode(room.code)}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(null)}
                  className="btn btn-secondary px-4 py-2"
                >
                  Keep it
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {room.code !== currentCode && (
                  <button
                    type="button"
                    onClick={() => onJoin(room.code)}
                    aria-label={`Join room ${formatRoomCode(room.code)}`}
                    className="btn btn-primary px-4 py-2"
                  >
                    Join
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirming(room.code)}
                  aria-label={`End room ${formatRoomCode(room.code)}`}
                  className="btn btn-secondary px-4 py-2"
                >
                  End
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
