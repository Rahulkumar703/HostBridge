import type { DmCallMedia, DmMessage } from '@hostbridge/shared';
import { useCallback, useState } from 'react';
import { ApiFailure } from './api';
import { ensurePermissions, fetchJoin, JoinProblem, type JoinRequest } from './join';
import { useDm } from '../state/dm';
import { useStore } from '../state/store';

/** Start a call from a chat, or join one from an invitation message. */
export function useCallActions(onJoin: (join: JoinRequest) => void) {
  const store = useStore();
  const dm = useDm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (media: DmCallMedia, title: string | undefined, getCode: () => Promise<string>) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        const video = media === 'video';
        await ensurePermissions(video);
        const code = await getCode();
        onJoin(await fetchJoin(store.withAuth, code, store.displayName, video, title));
      } catch (e) {
        setError(
          e instanceof ApiFailure || e instanceof JoinProblem
            ? e.message
            : 'Could not start the call.',
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, onJoin, store.withAuth, store.displayName],
  );

  const start = useCallback(
    (conversationId: string, peerName: string, media: DmCallMedia) =>
      run(media, peerName, () => dm.startCall(conversationId, media)),
    [run, dm],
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

  return { start, joinInvite, joinCode, busy, error, clearError: () => setError(null) };
}
