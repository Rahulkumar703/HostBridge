import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Participant, ParticipantsResponse } from '@hostbridge/shared';
import type { RoomsApi } from '../api/roomsClient';
import { hostActionMessage } from './hostErrors';
import { HostRowActions } from './HostRowActions';
import { CameraIcon, MicIcon, RefreshIcon } from './Icons';
import { IconButton } from './IconButton';
import { RoomTile } from './RoomTile';

const TINTS = [
  'bg-accent/20 text-accent',
  'bg-ok/20 text-ok',
  'bg-warn/20 text-warn',
  'bg-fg/15 text-fg',
];

function tintFor(id: string): string {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return TINTS[hash % TINTS.length]!;
}

function Avatar({ name, id }: { name: string; id: string }) {
  const initial = ([...name.trim()][0] ?? '?').toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold ${tintFor(id)}`}
    >
      {initial}
    </span>
  );
}

interface ManagePeopleProps {
  code: string;
  rooms: RoomsApi;
  getAccessToken(): Promise<string | null>;
  /** The host's own identity, hidden from the list (the host is never muted or removed). */
  selfIdentity?: string;
  /** The room as the server has it, each time it is read. */
  onLoaded?(room: ParticipantsResponse): void;
  /** The first two tiles of the grid (room and chat locks), supplied by the room switches. */
  leadTiles?: ReactNode;
  /** An error message shown under the tiles. */
  notice?: ReactNode;
}

function toggled(set: ReadonlySet<string>, id: string, on: boolean): Set<string> {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

/**
 * Host-only people part of the room settings: microphones and cameras for everyone, and for each person
 * microphone, camera and remove. Loaded once, no polling. Microphone and camera are permissions the
 * host takes away and gives back; the host can never switch a microphone on, people do that themselves.
 */
export function ManagePeople({
  code,
  rooms,
  getAccessToken,
  selfIdentity,
  onLoaded,
  leadTiles,
  notice,
}: ManagePeopleProps) {
  const [people, setPeople] = useState<Participant[] | null>(null);
  const [micOff, setMicOff] = useState<ReadonlySet<string>>(new Set());
  const [allMicOff, setAllMicOff] = useState(false);
  const [camOff, setCamOff] = useState<ReadonlySet<string>>(new Set());
  const [allCamOff, setAllCamOff] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (action: (token: string) => Promise<void>): Promise<boolean> => {
      setBusy(true);
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('signed out');
        await action(token);
        setFailed(null);
        return true;
      } catch (error) {
        setFailed(hostActionMessage(error));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [getAccessToken],
  );

  const refresh = useCallback(async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      const room = await rooms.getRoom(code, token);
      const off = (kind: 'micOff' | 'cameraOff') =>
        new Set(room.participants.filter((person) => person[kind]).map((p) => p.identity));
      setPeople(room.participants);
      setAllMicOff(room.micsOff === true);
      setMicOff(off('micOff'));
      setAllCamOff(room.camerasOff === true);
      setCamOff(off('cameraOff'));
      onLoaded?.(room);
      setFailed(null);
    } catch (error) {
      setFailed(hostActionMessage(error));
    }
  }, [code, getAccessToken, onLoaded, rooms]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function micsAll() {
    const next = !allMicOff;
    if (!(await run((token) => rooms.setMicrophoneAllowed(code, !next, token)))) return;
    setAllMicOff(next);
    setMicOff(next ? new Set((people ?? []).map((p) => p.identity)) : new Set());
  }

  async function camerasAll() {
    const next = !allCamOff;
    if (!(await run((token) => rooms.setCameraAllowed(code, !next, token)))) return;
    setAllCamOff(next);
    setCamOff(next ? new Set((people ?? []).map((p) => p.identity)) : new Set());
  }

  async function micOne(id: string) {
    const next = !micOff.has(id);
    if (await run((token) => rooms.setMicrophoneAllowed(code, !next, token, id))) {
      setMicOff((set) => toggled(set, id, next));
    }
  }

  async function cameraOne(id: string) {
    const next = !camOff.has(id);
    if (await run((token) => rooms.setCameraAllowed(code, !next, token, id))) {
      setCamOff((set) => toggled(set, id, next));
    }
  }

  async function remove(id: string) {
    if (await run((token) => rooms.removeParticipant(code, id, token))) await refresh();
  }

  const others = (people ?? []).filter((person) => person.identity !== selfIdentity);

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
      <div className="grid min-w-0 grid-cols-2 gap-2">
        {leadTiles}
        <RoomTile
          icon={<MicIcon off={allMicOff} />}
          label={allMicOff ? 'Allow mics' : 'Turn off mics'}
          state={allMicOff ? 'Off for all' : 'Allowed'}
          hint="Microphones for everyone in the room."
          pressed={allMicOff}
          disabled={busy}
          onClick={() => void micsAll()}
        />
        <RoomTile
          icon={<CameraIcon off={allCamOff} />}
          label={allCamOff ? 'Allow cameras' : 'Turn off cameras'}
          state={allCamOff ? 'Off for all' : 'Allowed'}
          hint="Cameras for everyone in the room."
          pressed={allCamOff}
          disabled={busy}
          onClick={() => void camerasAll()}
        />
      </div>
      {notice}
      {failed && (
        <p role="alert" className="alert-glass alert-glass-warn px-3 py-2 text-xs">
          {failed}
        </p>
      )}
      <div className="flex min-w-0 items-center justify-between">
        <p className="label">People</p>
        <IconButton label="Refresh people" onClick={() => void refresh()}>
          <RefreshIcon />
        </IconButton>
      </div>
      {people && others.length === 0 && (
        <p className="text-sm text-muted">Nobody else is in the room yet.</p>
      )}
      <ul aria-label="People in the room" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
        {others.map((person) => {
          const name = person.name || 'Guest';
          return (
            <li
              key={person.identity}
              className="row-glass grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5 rounded-field px-2 py-1.5"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Avatar name={person.name} id={person.identity} />
                <span className="min-w-0 flex-1 truncate text-sm" title={name}>
                  {name}
                </span>
              </div>
              <HostRowActions
                name={name}
                micOff={micOff.has(person.identity)}
                cameraOff={camOff.has(person.identity)}
                busy={busy}
                alwaysVisible
                onToggleMic={() => void micOne(person.identity)}
                onToggleCamera={() => void cameraOne(person.identity)}
                onRemove={() => void remove(person.identity)}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
