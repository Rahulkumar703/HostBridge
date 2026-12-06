import { useEffect, useState } from 'react';
import { DEVICE_ERROR_HIDE_MS, isTransientDeviceError } from '../realtime/errorMessages';
import type { CallState } from '../realtime/types';

/**
 * The error to show. A transient device error hides after a delay and shows again when a
 * new occurrence arrives (even an identical one); other errors stay.
 */
export function useAutoHideError(state: Pick<CallState, 'error' | 'errorSeq'>): CallState['error'] {
  const { error } = state;
  const errorSeq = state.errorSeq ?? 0;
  const [hiddenSeq, setHiddenSeq] = useState<number | null>(null);
  const transient = error !== null && isTransientDeviceError(error);

  useEffect(() => {
    if (!transient) return;
    const timer = setTimeout(() => setHiddenSeq(errorSeq), DEVICE_ERROR_HIDE_MS);
    return () => clearTimeout(timer);
  }, [transient, errorSeq]);

  return transient && hiddenSeq === errorSeq ? null : error;
}
