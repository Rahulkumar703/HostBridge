import { MyRoomsSkeleton } from './skeletons/RoomSkeletons';
import { formatRoomCode } from '@hostbridge/shared';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { MyRoom } from '@hostbridge/shared';
import { CloseIcon, GearIcon, LogInIcon, TrashIcon } from './Icons';
import { DirectCallHistory } from './DirectCallHistory';
import { RoomControls } from './RoomControls';
import { deleteRoomHistory, pruneRoomHistory } from './historyCleanup';
import type { RoomsApi } from '../api/roomsClient';
import type { DmStoreApi } from '../messaging/dmStore';
import { ShareStoreProvider } from './ShareSubtitlesDialog';

interface MyRoomsProps {
  rooms: RoomsApi;
  getAccessToken(): Promise<string | null>;
  /** The room this person is in right now, if any. */
  currentCode: string | null;
  onJoin(code: string): void;
  /** Called after the room they are in was ended, so the call screen can close. */
  onEndedCurrent(): void;
  /** Owner controls for the open room (people, switches, end room), shown as a Live now card. */
  renderLive?(code: string): ReactNode;
  /** The chat store: lets saved subtitles be shared to any chat. Omit to hide Share. */
  dm?: DmStoreApi;
}

/** How long after joining a room the list is read again, to show the end time the join moved. */
export const JOIN_REFRESH_DELAY_MS = 3000;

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
  renderLive,
  dm,
}: MyRoomsProps) {
  const [list, setList] = useState<MyRoom[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      const mine = await rooms.listMyRooms(token);
      setList(mine);
      setFailed(false);
      void pruneRoomHistory(mine.map((room) => room.code));
    } catch {
      setFailed(true);
    }
  }, [getAccessToken, rooms]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The end time moves when the owner joins (ADR-0009): read it again when the window comes
  // back, and a moment after joining (the media server reports the join a little later).
  useEffect(() => {
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  useEffect(() => {
    if (!currentCode) return;
    const timer = setTimeout(() => void refresh(), JOIN_REFRESH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [currentCode, refresh]);

  async function end(code: string) {
    setBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      await rooms.endRoom(code, token);
      void deleteRoomHistory(code);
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
    <ShareStoreProvider value={dm ?? null}>
      <section aria-label="My rooms" className="grid gap-4">
        <p className="text-sm text-muted">
          Rooms you created that are still open. You can have a limited number open at once.
        </p>
        {failed && (
          <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
            Could not load or change your rooms. Try again.
          </p>
        )}
        {list === null && !failed && <MyRoomsSkeleton label="Loading" />}
        {list?.length === 0 && <p className="text-muted">You have no open rooms.</p>}
        <ul className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
          {list?.map((room) =>
            room.code === currentCode && renderLive ? (
              <li
                key={room.code}
                aria-label={`Live room ${formatRoomCode(room.code)}`}
                className="grid gap-3 row-glass rounded-card border-accent p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono tracking-widest text-accent">
                      {formatRoomCode(room.code)}
                    </p>
                    <p className="text-sm text-muted">{expiresText(room.expiresAt)}</p>
                  </div>
                  <span className="pill-glass text-accent">
                    <span aria-hidden className="dot bg-current" />
                    Live now
                  </span>
                </div>
                {renderLive(room.code)}
              </li>
            ) : (
              <li key={room.code} className="grid gap-3 row-glass rounded-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono tracking-widest text-accent">
                      {formatRoomCode(room.code)}
                    </p>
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
                        className="btn btn-danger btn-sm"
                      >
                        <TrashIcon />
                        Yes, end {formatRoomCode(room.code)}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirming(null)}
                        className="btn-secondary-glass btn-sm"
                      >
                        <CloseIcon />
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
                          className="btn btn-primary btn-sm"
                        >
                          <LogInIcon />
                          Join
                        </button>
                      )}
                      {room.code !== currentCode && (
                        <button
                          type="button"
                          onClick={() => setExpanded(expanded === room.code ? null : room.code)}
                          aria-label={`Controls for room ${formatRoomCode(room.code)}`}
                          aria-expanded={expanded === room.code}
                          className={`btn-secondary-glass btn-sm ${expanded === room.code ? 'gold-glass border-transparent text-accent-ink' : ''}`}
                        >
                          <GearIcon />
                          Controls
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setConfirming(room.code)}
                        aria-label={`End room ${formatRoomCode(room.code)}`}
                        className="btn-secondary-glass btn-sm"
                      >
                        <TrashIcon />
                        End
                      </button>
                    </div>
                  )}
                </div>
                {expanded === room.code && room.code !== currentCode && (
                  <RoomControls code={room.code} rooms={rooms} getAccessToken={getAccessToken} />
                )}
              </li>
            ),
          )}
        </ul>
        {list && <DirectCallHistory exclude={list.map((room) => room.code)} />}
      </section>
    </ShareStoreProvider>
  );
}
