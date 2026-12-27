import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { CaptionRow, CaptionView } from '@hostbridge/shared';

/**
 * Tells main what captions to draw over the website, and where: the rectangle of the same captions
 * in the app page. At most one message per animation frame, only on a change; `null` when none.
 */
export function useCaptionMirror(
  area: RefObject<HTMLElement | null>,
  block: RefObject<HTMLElement | null>,
  view: { rows: CaptionRow[]; compact: boolean; on: boolean; canDetach: boolean },
  send: ((captions: CaptionView) => void) | undefined,
): () => void {
  const latest = useRef({ view, send });
  latest.current = { view, send };
  const last = useRef('null');
  const frame = useRef<number | null>(null);

  const report = useCallback((captions: CaptionView) => {
    const key = JSON.stringify(captions);
    if (key === last.current) return;
    last.current = key;
    latest.current.send?.(captions);
  }, []);

  const schedule = useCallback(() => {
    if (frame.current !== null || !latest.current.send) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const { rows, compact, on, canDetach } = latest.current.view;
      const rect = block.current?.getBoundingClientRect();
      if (!on || rows.length === 0 || !rect || rect.width < 1 || rect.height < 1)
        return report(null);
      const at = (value: number) => Math.max(0, Math.round(value));
      report({
        // Rounded up: a narrower view would wrap the text differently.
        rect: {
          x: at(rect.left),
          y: at(rect.top),
          width: Math.ceil(rect.width),
          height: Math.ceil(rect.height),
        },
        compact,
        rows,
        ...(canDetach ? { canDetach } : {}),
      });
    });
  }, [block, report]);

  useLayoutEffect(schedule);

  useEffect(() => {
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => schedule());
    if (area.current) observer?.observe(area.current);
    if (block.current) observer?.observe(block.current);
    window.addEventListener('resize', schedule);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', schedule);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      report(null);
    };
  }, [area, block, schedule, report]);

  return schedule;
}
