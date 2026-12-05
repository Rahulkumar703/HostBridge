import { useCallback, useEffect, useState } from 'react';
import type { Participant } from '@hostbridge/shared';
import type { RoomsApi } from '../api/roomsClient';
import { RoomSwitches } from './RoomSwitches';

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

/** Owner controls (D-09): see who is in the room, remove a person, end the room for everyone. */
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
    <section aria-label="Room owner controls" className="card grid gap-4 p-6">
      <p className="eyebrow">Owner</p>
      <h3 className="-mt-2 text-lg font-semibold tracking-tight">Room controls</h3>
      <RoomSwitches code={code} rooms={rooms} getAccessToken={getAccessToken} />
      {failed && (
        <p role="alert" className="text-sm text-warn">
          Could not update the list or complete that action. Try again.
        </p>
      )}
      {others.length === 0 ? (
        <p className="text-sm text-muted">Nobody else is in the room yet.</p>
      ) : (
        <ul className="grid gap-2">
          {others.map((participant) => (
            <li key={participant.identity} className="flex items-center justify-between gap-3">
              <span className="truncate">{participant.name || 'Guest'}</span>
              <button
                type="button"
                disabled={busy}
                aria-label={`Remove ${participant.name || 'Guest'}`}
                onClick={() =>
                  void act(async (token) => {
                    await rooms.removeParticipant(code, participant.identity, token);
                    await refresh();
                  })
                }
                className="btn btn-secondary"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {confirmingEnd ? (
        <div className="grid gap-3 rounded-field border border-danger/50 bg-danger/10 p-4">
          <p className="text-sm">End the room for everyone? Nobody can join it again.</p>
          <div className="flex gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void act(async (token) => {
                  await rooms.endRoom(code, token);
                  onEnded();
                })
              }
              className="btn btn-danger"
            >
              Yes, end the room
            </button>
            <button
              type="button"
              onClick={() => setConfirmingEnd(false)}
              className="btn btn-secondary"
            >
              Keep it open
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirmingEnd(true)} className="btn btn-danger">
          End room
        </button>
      )}
    </section>
  );
}
