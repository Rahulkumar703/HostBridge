import { useEffect, useState } from 'react';
import type { UpdateStatus } from '@hostbridge/shared';

/** The updater's current status, kept in step with the main process. No polling. */
export function useUpdateStatus(): [UpdateStatus, (s: UpdateStatus) => void] {
  const [status, setStatus] = useState<UpdateStatus>({ state: 'idle' });
  useEffect(() => {
    let alive = true;
    void window.hostbridge.updates
      .getStatus()
      .then((s) => alive && setStatus(s))
      .catch(() => undefined);
    const off = window.hostbridge.updates.onStatus((s) => alive && setStatus(s));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return [status, setStatus];
}
