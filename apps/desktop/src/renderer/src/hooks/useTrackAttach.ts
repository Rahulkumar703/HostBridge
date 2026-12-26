import { useEffect, useState, type RefObject } from 'react';
import type { AttachableTrack } from '../realtime/types';
import { useWindowShown } from './useWindowShown';

/** True while the element is on screen (scrolled into view) and the window is really shown (not hidden or minimized). */
export function useOnScreen(ref: RefObject<Element | null>): boolean {
  const [intersecting, setIntersecting] = useState(true);
  const shown = useWindowShown();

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

  return intersecting && shown;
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
