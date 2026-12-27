import { useEffect, useRef, useState } from 'react';
import type { BrowserState } from '@hostbridge/shared';

/** How long the address bar shows after it was called up, and how long it waits before hiding. */
export const BAR_FLASH_MS = 2500;
export const BAR_HIDE_MS = 600;

/**
 * Whether the address bar (or the call buttons, at the bottom edge) shows: while something holds it (mouse, keyboard, home page), and for a
 * moment after a new address or after the mouse reached the website's top edge (it may rest there,
 * so nothing more is heard of it). At most one timer, and only after something changed.
 */
export function useAutoHideBar(
  url: string,
  pointer: BrowserState['pointer'],
  held: boolean,
  /** The edge of the website that calls it up. */
  edge: 'top' | 'bottom' = 'top',
): boolean {
  const [linger, setLinger] = useState(edge === 'top');
  const flash = useRef<{ url: string; byMouse: boolean; until: number } | null>(
    // The call buttons do not show by themselves, only when they are called.
    edge === 'top' ? null : { url, byMouse: false, until: 0 },
  );
  useEffect(() => {
    const top = pointer === edge;
    if (held) setLinger(true);
    if (top || flash.current?.url !== url) {
      flash.current = { url, byMouse: top, until: Date.now() + BAR_FLASH_MS };
      setLinger(true);
    } else if (flash.current.byMouse && (pointer !== null || held)) flash.current.until = 0;
    if (held) return;
    const wait = Math.max(BAR_HIDE_MS, flash.current.until - Date.now());
    const timer = setTimeout(() => setLinger(false), wait);
    return () => clearTimeout(timer);
  }, [url, pointer, held, edge]);
  return held || linger;
}
