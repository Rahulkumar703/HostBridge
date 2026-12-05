import { useEffect, useState, type RefObject } from 'react';
import type { HostBridgeApi } from '@hostbridge/shared';
import type { AttachableTrack } from '../realtime/types';

/** True while the element is on screen (scrolled into view) and the window is really shown (not hidden or minimized). */
export function useOnScreen(ref: RefObject<Element | null>): boolean {
  const [intersecting, setIntersecting] = useState(true);
  const [pageShown, setPageShown] = useState(() => document.visibilityState !== 'hidden');
  // Hiding the window with its shortcut or minimizing it does not change document.visibilityState
  // (background throttling is off so audio keeps running), so main tells the page itself.
  const [windowShown, setWindowShown] = useState(true);

  useEffect(() => {
    const onChange = () => setPageShown(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  useEffect(() => {
    // The bridge is missing in plain-browser tests; then only the page state counts.
    const bridge = (window as { hostbridge?: Partial<HostBridgeApi> }).hostbridge;
    return bridge?.onWindowVisibility?.((state) => setWindowShown(state.visible));
  }, []);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      if (last) setIntersecting(last.isIntersecting);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return intersecting && pageShown && windowShown;
}

/**
 * Attaches `track` to the media element only while `active`. Detaching stops the video from being
 * decoded for tiles nobody can see; it is attached again as soon as the tile or window returns.
 */
export function useTrackAttach(
  track: AttachableTrack | null,
  elementRef: RefObject<HTMLMediaElement | null>,
  active: boolean,
): void {
  useEffect(() => {
    const element = elementRef.current;
    if (!element || !track || !active) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track, elementRef, active]);
}
