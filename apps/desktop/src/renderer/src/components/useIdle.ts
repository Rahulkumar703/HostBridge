import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * True while the person is active; false after `ms` without a mouse move, key or touch.
 * One timeout at a time, cleared on every activity, so an idle app has no running timers.
 */
export function useIdle(ms: number): { active: boolean; wake(): void } {
  const [active, setActive] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const wake = useCallback(() => {
    setActive(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setActive(false), ms);
  }, [ms]);

  useEffect(() => {
    wake();
    return () => clearTimeout(timer.current);
  }, [wake]);

  return { active, wake };
}
