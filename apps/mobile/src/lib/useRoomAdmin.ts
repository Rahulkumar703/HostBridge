import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { ApiFailure, api } from './api';
import {
  NO_PERMISSIONS,
  hostActionMessage,
  isOff,
  seedPermissions,
  setAll,
  setOne,
  type Kind,
  type Permissions,
  type PersonPerm,
} from './roomControls';

interface Admin {
  locked: boolean;
  chatClosed: boolean;
  perms: Permissions;
}

/**
 * The owner's controls for the room being called. Every change shows at once and is undone with
 * a message if the server refuses (nothing is polled; the sheet reads the people from the call).
 */
export function useRoomAdmin(code: string, open: boolean, people: readonly PersonPerm[]) {
  const { withAuth } = useStore();
  const [state, setState] = useState<Admin>({
    locked: false,
    chatClosed: false,
    perms: NO_PERMISSIONS,
  });
  const ref = useRef(state);
  ref.current = state;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const peopleRef = useRef(people);
  peopleRef.current = people;

  // Each time the sheet opens: read the two locks from the server and the grants from the call.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError(null);
    setState((s) => ({ ...s, perms: seedPermissions(peopleRef.current) }));
    void withAuth((u, t) => api.roomParticipants(u, t, code))
      .then((r) => {
        if (!alive) return;
        setState((s) => ({
          locked: r.locked,
          chatClosed: r.chatClosed,
          // The server remembers these; an older one does not say (then: what the call shows).
          perms: {
            ...s.perms,
            allMicOff: r.micsOff ?? s.perms.allMicOff,
            allCamOff: r.camerasOff ?? s.perms.allCamOff,
          },
        }));
      })
      .catch((e: unknown) => {
        if (alive) setError(hostActionMessage(e instanceof ApiFailure ? e.status : 0));
      });
    return () => {
      alive = false;
    };
  }, [open, code, withAuth]);

  const change = useCallback(
    async (next: Partial<Admin>, request: () => Promise<unknown>): Promise<boolean> => {
      const before = ref.current;
      setState((s) => ({ ...s, ...next }));
      setBusy(true);
      try {
        await request();
        setError(null);
        return true;
      } catch (e) {
        setState(before);
        setError(hostActionMessage(e instanceof ApiFailure ? e.status : 0));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const setLocked = (locked: boolean) =>
    change({ locked }, () => withAuth((u, t) => api.setRoomLocked(u, t, code, locked)));
  const setChatClosed = (chatClosed: boolean) =>
    change({ chatClosed }, () => withAuth((u, t) => api.setChatClosed(u, t, code, chatClosed)));

  /** Everyone but the owner. `off` true takes the permission away. */
  const setEveryone = (kind: Kind, off: boolean) =>
    change({ perms: setAll(ref.current.perms, kind, off, peopleRef.current) }, () =>
      withAuth((u, t) =>
        kind === 'mic'
          ? api.setMicrophoneAllowed(u, t, code, !off)
          : api.setCameraAllowed(u, t, code, !off),
      ),
    );
  const setPerson = (kind: Kind, identity: string, off: boolean) =>
    change({ perms: setOne(ref.current.perms, kind, identity, off) }, () =>
      withAuth((u, t) =>
        kind === 'mic'
          ? api.setMicrophoneAllowed(u, t, code, !off, identity)
          : api.setCameraAllowed(u, t, code, !off, identity),
      ),
    );
  const remove = (identity: string) =>
    change({}, () => withAuth((u, t) => api.removeParticipant(u, t, code, identity)));

  return {
    ...state,
    error,
    busy,
    off: (kind: Kind, identity: string) => isOff(state.perms, kind, identity),
    setLocked,
    setChatClosed,
    setEveryone,
    setPerson,
    remove,
  };
}
