import { useEffect, useRef, useState } from 'react';
import type { BrowserState } from '@hostbridge/shared';

/** How long the address bar shows after it was called up, and how long it waits before hiding. */
export const BAR_FLASH_MS = 2500;
export const BAR_HIDE_MS = 600;

/**
 * Whether the address bar shows: while something holds it (mouse, keyboard, home page), and for a
 * moment after a new address or after the mouse reached the website's top edge (it may rest there,
 * so nothing more is heard of it). At most one timer, and only after something changed.
 */
export function useAutoHideBar(
  url: string,
  pointer: BrowserState['pointer'],
  held: boolean,
): boolean {
  const [linger, setLinger] = useState(true);
  const flash = useRef<{ url: string; byMouse: boolean; until: number } | null>(null);
  useEffect(() => {
    const top = pointer === 'top';
    if (held) setLinger(true);
    if (top || flash.current?.url !== url) {
      flash.current = { url, byMouse: top, until: Date.now() + BAR_FLASH_MS };
      setLinger(true);
    } else if (flash.current.byMouse && (pointer === 'inside' || held)) flash.current.until = 0;
    if (held) return;
    const wait = Math.max(BAR_HIDE_MS, flash.current.until - Date.now());
    const timer = setTimeout(() => setLinger(false), wait);
    return () => clearTimeout(timer);
  }, [url, pointer, held]);
  return held || linger;
}
