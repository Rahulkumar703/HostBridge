import { useLayoutEffect, useSyncExternalStore } from 'react';

/**
 * Counts what is drawn over the app page (dialogs, menus, popups). The browser-mode website is a
 * native view above the whole page, so it is hidden while this count is not zero.
 */
let count = 0;
const listeners = new Set<() => void>();

function change(by: number): void {
  count += by;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const anyOpen = () => count > 0;

/** Call in anything that can be drawn over the call area; `open` says whether it is showing. */
export function useRegisterOverlay(open = true): void {
  useLayoutEffect(() => {
    if (!open) return;
    change(1);
    return () => change(-1);
  }, [open]);
}

export function useOverlayOpen(): boolean {
  return useSyncExternalStore(subscribe, anyOpen);
}
