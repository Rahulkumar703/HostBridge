import type { ParticipantView } from '../realtime/types';
import { PinIcon } from './Icons';

/**
 * Everyone in the call, each with a Pin button that puts that person on the big tile. Shown from
 * the participants icon in the header when no pinned stage is open yet.
 */
export function PeopleList({
  participants,
  pinnedId,
  onPin,
}: {
  participants: ParticipantView[];
  pinnedId: string | null;
  onPin(id: string | null): void;
}) {
  return (
    <aside
      aria-label="People"
      className="card absolute top-2 right-2 z-40 grid max-h-[70%] w-64 animate-rise gap-2 overflow-y-auto p-3 [scrollbar-width:none]"
    >
      <p className="label">People ({participants.length})</p>
      <ul className="grid gap-1">
        {participants.map((participant) => {
          const pinned = participant.id === pinnedId;
          return (
            <li
              key={participant.id}
              className="flex items-center justify-between gap-2 rounded-field px-2 py-1.5 hover:bg-surface-2"
            >
              <span className="min-w-0 truncate">
                {participant.name}
                {/* "(you)" is its own element, so another person cannot fake it with their name. */}
                {participant.isLocal && <span className="ml-1 text-muted">(you)</span>}
              </span>
              <button
                type="button"
                onClick={() => onPin(pinned ? null : participant.id)}
                aria-pressed={pinned}
                aria-label={pinned ? `Unpin ${participant.name}` : `Pin ${participant.name}`}
                title={pinned ? 'Unpin' : 'Pin to the big tile'}
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition ${pinned ? 'bg-accent text-accent-ink' : 'text-muted hover:text-fg'}`}
              >
                <PinIcon off={pinned} />
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
