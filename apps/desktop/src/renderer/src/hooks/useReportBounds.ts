import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { BrowserBounds } from '@hostbridge/shared';

/**
 * Tells main where the website goes: the box's rectangle in whole pixels, or `null` while it is
 * hidden, has no size or is gone. At most one message per animation frame, and only on a change.
 */
export function useReportBounds(
  box: RefObject<HTMLElement | null>,
  hidden: boolean,
  send: (bounds: BrowserBounds) => void,
  bare = false,
): void {
  const bareRef = useRef(bare);
  bareRef.current = bare;
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const sendRef = useRef(send);
  sendRef.current = send;
  const last = useRef<string | null>(null);
  const frame = useRef<number | null>(null);

  const report = useCallback((bounds: BrowserBounds) => {
    const key = JSON.stringify(bounds);
    if (key === last.current) return;
    last.current = key;
    sendRef.current(bounds);
  }, []);

  const schedule = useCallback(() => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const rect = box.current?.getBoundingClientRect();
      if (hiddenRef.current || !rect || rect.width < 1 || rect.height < 1) return report(null);
      const pixel = (value: number) => Math.max(0, Math.round(value));
      report({
        x: pixel(rect.left),
        y: pixel(rect.top),
        width: pixel(rect.width),
        height: pixel(rect.height),
        ...(bareRef.current ? { bare: true } : {}),
      });
    });
  }, [box, report]);

  // After every render: the box can move without changing its size.
  useLayoutEffect(schedule);

  useEffect(() => {
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => schedule());
    if (box.current) observer?.observe(box.current);
    window.addEventListener('resize', schedule);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', schedule);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      report(null);
    };
  }, [box, schedule, report]);
}
