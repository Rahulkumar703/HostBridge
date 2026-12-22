import { useEffect, useState } from 'react';
import type { HostBridgeApi } from '@hostbridge/shared';

/**
 * True while the window is really shown: the page is visible and main has not hidden or minimized
 * it (hiding does not change document.visibilityState because background throttling is off).
 */
export function useWindowShown(): boolean {
  const [pageShown, setPageShown] = useState(() => document.visibilityState !== 'hidden');
  const [windowShown, setWindowShown] = useState(true);
  useEffect(() => {
    const onChange = () => setPageShown(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  useEffect(() => {
    const bridge = (window as { hostbridge?: Partial<HostBridgeApi> }).hostbridge;
    return bridge?.onWindowVisibility?.((state) => setWindowShown(state.visible));
  }, []);
  return pageShown && windowShown;
}
