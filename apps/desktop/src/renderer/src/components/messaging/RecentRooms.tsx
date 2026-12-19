import { formatRoomCode, listTime } from '@hostbridge/shared';
import { useEffect, useSyncExternalStore } from 'react';
import type { DmStoreApi } from '../../messaging/dmStore';
import { CloseIcon, LogInIcon } from '../Icons';

interface Props {
  store: DmStoreApi;
  /** Joining is paused while a call is being set up. */
  disabled: boolean;
  onJoin(code: string): void;
}

/** Rooms this person joined by code before (ADR-0028). Ended rooms stay visible but cannot be opened. */
export function RecentRooms({ store, disabled, onJoin }: Props) {
  const { recentRooms, recentRoomsError } = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    void store.loadRecentRooms();
  }, [store]);

  const now = new Date();
  return (
    <section aria-label="Recent rooms" className="mx-auto mt-4 grid w-full max-w-md gap-2">
      <h3 className="text-sm font-semibold text-muted">Recent rooms</h3>
      {recentRoomsError && (
        <p role="alert" className="alert-glass alert-glass-warn p-2 text-sm">
          Could not load or change your recent rooms. Try again later.
        </p>
      )}
      {recentRooms !== null && recentRooms.length === 0 && !recentRoomsError && (
        <p className="text-sm text-muted">Rooms you join by code appear here.</p>
      )}
      <ul className="grid gap-2">
        {recentRooms?.map((room) => {
          const code = formatRoomCode(room.code);
          const ended = room.state === 'ended';
          return (
            <li
              key={room.code}
              data-state={room.state}
              className={`row-glass flex items-center gap-3 rounded-card px-3 py-2 ${ended ? 'opacity-60' : ''}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono tracking-widest text-accent">{code}</span>
                <span className="block text-xs text-muted">
                  {ended ? 'Ended' : 'Open'} · Last joined {listTime(room.lastJoinedAt, now)}
                </span>
              </span>
              {!ended && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onJoin(room.code)}
                  aria-label={`Join room ${code}`}
                  className="btn btn-primary btn-sm focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40"
                >
                  <LogInIcon />
                  Join
                </button>
              )}
              <button
                type="button"
                onClick={() => void store.removeRecentRoom(room.code)}
                aria-label={`Remove room ${code} from recent rooms`}
                title="Remove"
                className="btn-secondary-glass btn-sm !px-2 focus-visible:outline-2 focus-visible:outline-accent [&_svg]:size-4"
              >
                <CloseIcon />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
