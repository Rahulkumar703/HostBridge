import { useEffect, useRef } from 'react';
import { CALL_RING_SECONDS } from '@hostbridge/shared';
import { playCalling, playCallWaiting, playRinging, RING_INTERVAL_MS } from '../realtime/appSounds';

function useRepeated(on: boolean, play: () => void, maxMs?: number): void {
  useEffect(() => {
    if (!on) return;
    play();
    const timer = setInterval(play, RING_INTERVAL_MS);
    const stop = maxMs === undefined ? undefined : setTimeout(() => clearInterval(timer), maxMs);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [on, play, maxMs]);
}

/**
 * The sounds of a call that rings: repeated while someone calls you (one short sound when you are
 * already in a call), and repeated while you wait for the person you called. `calling` ends when
 * they answer; it is also silent once the invitation has turned into a missed call.
 */
export function useCallSounds(opts: {
  /** The message id of the call that rings here, or null. */
  incoming: string | null;
  inCall: boolean;
  /** You called someone and nobody has joined yet. */
  calling: boolean;
}): void {
  const { incoming, inCall, calling } = opts;
  useRepeated(incoming !== null && !inCall, playRinging);
  useRepeated(calling, playCalling, CALL_RING_SECONDS * 1000);
  const announced = useRef<string | null>(null);
  useEffect(() => {
    // Once for each call: leaving or joining must not repeat it.
    if (incoming !== null && inCall && announced.current !== incoming) playCallWaiting();
    announced.current = incoming;
  }, [incoming, inCall]);
}
