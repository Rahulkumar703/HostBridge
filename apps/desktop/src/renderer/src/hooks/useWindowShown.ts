import { useSyncExternalStore } from 'react';
import type { HostBridgeApi } from '@hostbridge/shared';

/**
 * Whether the window is really shown: the page is visible and main has not hidden or minimized it
 * (hiding does not change document.visibilityState because background throttling is off).
 * One store for the whole app: main only reports changes, so something that appears while the
 * window is hidden (a video tile after a reconnect) must find the last report here.
 */
const listeners = new Set<() => void>();
let windowShown = true;
let stop: (() => void) | null = null;

const notify = () => {
  for (const listener of [...listeners]) listener();
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!stop) {
    document.addEventListener('visibilitychange', notify);
    // The bridge is missing in plain-browser tests; then only the page state counts.
    const bridge = (window as { hostbridge?: Partial<HostBridgeApi> }).hostbridge;
    const off = bridge?.onWindowVisibility?.((state) => {
      if (state.visible === windowShown) return;
      windowShown = state.visible;
      notify();
    });
    stop = () => {
      document.removeEventListener('visibilitychange', notify);
      off?.();
    };
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    stop?.();
    stop = null;
    windowShown = true;
  };
}

const isShown = () => windowShown && document.visibilityState !== 'hidden';

export const useWindowShown = (): boolean => useSyncExternalStore(subscribe, isShown);
