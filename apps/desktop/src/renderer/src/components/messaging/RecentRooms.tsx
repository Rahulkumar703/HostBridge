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

/** Empty state: a door with a key code plate, drawn with currentColor so it follows the theme. */
function EmptyRoomsArt() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 120 96"
      className="h-24 w-28 text-accent"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="14" y="30" width="46" height="52" rx="8" opacity="0.45" />
      <rect x="40" y="14" width="46" height="62" rx="8" />
      <circle cx="75" cy="46" r="3" fill="currentColor" />
      <rect x="52" y="24" width="22" height="8" rx="4" opacity="0.7" />
      <path d="M92 58h14m-6-6 6 6-6 6" opacity="0.8" />
      <path d="M20 88h80" opacity="0.3" />
    </svg>
  );
}

/**
 * Rooms this person joined by code before (ADR-0028), as tiles. Ended or expired rooms are not
 * shown: they cannot be opened, so they would only be clutter.
 */
export function RecentRooms({ store, disabled, onJoin }: Props) {
  const { recentRooms, recentRoomsError } = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    void store.loadRecentRooms();
  }, [store]);

  const now = new Date();
  const open = recentRooms?.filter((room) => room.state !== 'ended') ?? null;
  return (
    <section aria-label="Recent rooms" className="mx-auto mt-6 grid w-full max-w-2xl gap-3">
      <h3 className="text-sm font-semibold text-muted">Recent rooms</h3>
      {recentRoomsError && (
        <p role="alert" className="alert-glass alert-glass-warn p-2 text-sm">
          Could not load or change your recent rooms. Try again later.
        </p>
      )}
      {open !== null && open.length === 0 && !recentRoomsError && (
        <div className="row-glass grid justify-items-center gap-2 rounded-card px-4 py-6 text-center">
          <EmptyRoomsArt />
          <p className="font-semibold">No recent rooms</p>
          <p className="max-w-xs text-sm text-muted">
            Rooms you join by code show up here as tiles, so you can jump back in with one click.
          </p>
        </div>
      )}
      {open !== null && open.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3">
          {open.map((room) => {
            const code = formatRoomCode(room.code);
            return (
              <li
                key={room.code}
                data-state={room.state}
                className="row-glass relative grid gap-3 rounded-card p-3"
              >
                <button
                  type="button"
                  onClick={() => void store.removeRecentRoom(room.code)}
                  aria-label={`Remove room ${code} from recent rooms`}
                  title="Remove"
                  className="btn-secondary-glass btn-sm absolute top-2 right-2 !size-7 !p-0 focus-visible:outline-2 focus-visible:outline-accent [&_svg]:size-3.5"
                >
                  <CloseIcon />
                </button>
                <span className="gold-glass grid size-10 place-items-center rounded-full text-accent-ink [&_svg]:size-5">
                  <LogInIcon />
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-mono text-sm tracking-widest text-accent">
                    {code}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    Last joined {listTime(room.lastJoinedAt, now)}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onJoin(room.code)}
                  aria-label={`Join room ${code}`}
                  className="btn btn-primary btn-sm w-full justify-center focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40"
                >
                  <LogInIcon />
                  Join
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
