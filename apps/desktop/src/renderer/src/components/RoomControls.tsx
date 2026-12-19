import { useCallback, useEffect, useState } from 'react';
import type { Participant } from '@hostbridge/shared';
import type { RoomsApi } from '../api/roomsClient';
import { CloseIcon } from './Icons';
import { IconButton } from './IconButton';
import { RoomSwitches } from './RoomSwitches';
import { HistoryDisclosure } from './HistoryDisclosure';
import { PeopleRowsSkeleton } from './skeletons/RoomSkeletons';

interface RoomControlsProps {
  code: string;
  rooms: RoomsApi;
  getAccessToken(): Promise<string | null>;
}

/** Owner controls for a room the owner has not joined yet: switches and who is inside. Loads once, no polling. */
export function RoomControls({ code, rooms, getAccessToken }: RoomControlsProps) {
  const [participants, setParticipants] = useState<Participant[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      setParticipants(await rooms.listParticipants(code, token));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [code, getAccessToken, rooms]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function remove(identity: string) {
    setBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      await rooms.removeParticipant(code, identity, token);
      await refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={`Controls for room ${code}`} className="grid gap-3">
      <RoomSwitches code={code} rooms={rooms} getAccessToken={getAccessToken} people={false} />
      <HistoryDisclosure code={code} />
      {failed && (
        <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
          Could not update the list or complete that action. Try again.
        </p>
      )}
      {participants === null && !failed && <PeopleRowsSkeleton label="Loading people" />}
      {participants?.length === 0 && (
        <p className="text-sm text-muted">Nobody is in this room yet.</p>
      )}
      {participants && participants.length > 0 && (
        <ul
          aria-label="People in the room"
          className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5"
        >
          {participants.map((participant) => {
            const name = participant.name || 'Guest';
            return (
              <li key={participant.identity} className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="grid size-7 shrink-0 place-items-center rounded-full row-glass text-xs font-semibold text-accent"
                >
                  {name.trim().charAt(0).toUpperCase() || '?'}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
                <IconButton
                  label={`Remove ${name}`}
                  tone="danger"
                  disabled={busy}
                  onClick={() => void remove(participant.identity)}
                >
                  <CloseIcon />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
