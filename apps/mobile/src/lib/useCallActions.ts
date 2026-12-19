import type { DmCallMedia, DmMessage } from '@hostbridge/shared';
import { useCallback, useState } from 'react';
import { ApiFailure } from './api';
import { ensurePermissions, fetchJoin, JoinProblem, type JoinRequest } from './join';
import { ringingInviteIn } from './incomingCall';
import { startFailure, type StartFailure } from './startFailure';
import { useDm } from '../state/dm';
import { useStore } from '../state/store';

/** A failed room or call start as one clear message (and a next step for the room limit). */
export function describeStartError(e: unknown, fallback: string): StartFailure {
  if (e instanceof ApiFailure) {
    const known = startFailure({ status: e.status, code: e.code, detail: e.detail }, '');
    return known.message ? known : { message: e.message };
  }
  return { message: e instanceof JoinProblem ? e.message : fallback };
}

/** Start a call from a chat, or join one from an invitation message. */
export function useCallActions(onJoin: (join: JoinRequest) => void) {
  const store = useStore();
  const dm = useDm();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<StartFailure | null>(null);

  const run = useCallback(
    async (media: DmCallMedia, title: string | undefined, getCode: () => Promise<string>) => {
      if (busy) return;
      setBusy(true);
      setFailure(null);
      try {
        const video = media === 'video';
        await ensurePermissions(video);
        const code = await getCode();
        onJoin(await fetchJoin(store.withAuth, code, store.displayName, video, title));
      } catch (e) {
        setFailure(describeStartError(e, 'Could not start the call.'));
      } finally {
        setBusy(false);
      }
    },
    [busy, onJoin, store.withAuth, store.displayName],
  );

  const start = useCallback(
    (conversationId: string, peerName: string, media: DmCallMedia) => {
      // A call already ringing from this person: join it. Otherwise the server answers with the
      // live room (or a new one); either way we only join the code it returns.
      const myId = store.session?.user.id ?? '';
      const ringing = ringingInviteIn(dm.messages[conversationId], Date.now(), myId);
      if (ringing?.roomCode) {
        const code = ringing.roomCode;
        return run(ringing.callMedia ?? media, peerName, () => Promise.resolve(code));
      }
      return run(media, peerName, () => dm.startCall(conversationId, media));
    },
    [run, dm, store.session],
  );

  const joinInvite = useCallback(
    (message: DmMessage, peerName: string) => {
      if (!message.roomCode) return Promise.resolve();
      const code = message.roomCode;
      return run(message.callMedia ?? 'voice', peerName, () => Promise.resolve(code));
    },
    [run],
  );

  /** Join a room by its code (recent rooms, room chats). */
  const joinCode = useCallback(
    (code: string, title: string | undefined, media: DmCallMedia = 'voice') =>
      run(media, title, () => Promise.resolve(code)),
    [run],
  );

  return {
    start,
    joinInvite,
    joinCode,
    busy,
    failure,
    error: failure?.message ?? null,
    clearError: () => setFailure(null),
  };
}
