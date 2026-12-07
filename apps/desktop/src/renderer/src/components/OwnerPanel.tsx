import { useCallback, useEffect, useState } from 'react';
import type { Participant } from '@hostbridge/shared';
import type { RoomsApi } from '../api/roomsClient';
import { CloseIcon, TrashIcon } from './Icons';
import { IconButton } from './IconButton';
import { RoomSwitches } from './RoomSwitches';
import { HistoryDisclosure } from './HistoryDisclosure';
import { deleteRoomHistory } from './historyCleanup';

const PILL = 'btn-secondary-glass !px-3 !py-1.5 !text-sm !font-medium';

interface OwnerPanelProps {
  code: string;
  /** The owner's own identity, so they cannot remove themselves. */
  selfIdentity: string;
  rooms: RoomsApi;
  getAccessToken(): Promise<string | null>;
  /** Called after the room was ended, so the call screen can close. */
  onEnded(): void;
  /** How often the list is refreshed (milliseconds). */
  pollMs?: number;
}

/** Owner controls (D-09), shown inside the live room's card in My rooms: switches, people, end room. */
export function OwnerPanel({
  code,
  selfIdentity,
  rooms,
  getAccessToken,
  onEnded,
  pollMs = 5000,
}: OwnerPanelProps) {
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [failed, setFailed] = useState(false);
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) return;
    try {
      setParticipants(await rooms.listParticipants(code, token));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [code, getAccessToken, rooms]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), pollMs);
    return () => clearInterval(timer);
  }, [refresh, pollMs]);

  async function act(action: (token: string) => Promise<void>) {
    setBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      await action(token);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const others = participants.filter((participant) => participant.identity !== selfIdentity);

  return (
    <section aria-label="Room owner controls" className="grid gap-3">
      <RoomSwitches code={code} rooms={rooms} getAccessToken={getAccessToken} />
      <HistoryDisclosure code={code} />
      {failed && (
        <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
          Could not update the list or complete that action. Try again.
        </p>
      )}
      {others.length === 0 ? (
        <p className="text-sm text-muted">Nobody else is in the room yet.</p>
      ) : (
        <ul aria-label="People in the room" className="grid gap-1.5">
          {others.map((participant) => {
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
                  onClick={() =>
                    void act(async (token) => {
                      await rooms.removeParticipant(code, participant.identity, token);
                      await refresh();
                    })
                  }
                >
                  <CloseIcon />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}

      {confirmingEnd ? (
        <div role="alertdialog" aria-label="End the room?" className="grid gap-2 alert-glass p-3">
          <p className="text-sm">End the room for everyone? Nobody can join it again.</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void act(async (token) => {
                  await rooms.endRoom(code, token);
                  void deleteRoomHistory(code);
                  onEnded();
                })
              }
              className={`${PILL} text-danger disabled:opacity-50`}
            >
              Yes, end the room
            </button>
            <button
              type="button"
              onClick={() => setConfirmingEnd(false)}
              className={`${PILL} text-fg`}
            >
              Keep it open
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmingEnd(true)}
          className={`${PILL} flex items-center gap-1.5 justify-self-start text-danger [&_svg]:size-4`}
        >
          <TrashIcon />
          End room
        </button>
      )}
    </section>
  );
}
