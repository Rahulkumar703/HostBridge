import { useEffect, type RefObject } from 'react';

/**
 * Marks a horizontally scrolling strip with data-more-start / data-more-end while there is more to
 * scroll in that direction (the `.scroll-fade` class in index.css turns those into soft edges).
 * Event driven: scroll and size changes only, no timers. `watch` re-measures when it changes.
 */
export function useScrollFade(ref: RefObject<HTMLElement | null>, watch?: unknown): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      el.toggleAttribute('data-more-start', el.scrollLeft > 1);
      el.toggleAttribute('data-more-end', el.scrollLeft < max - 1);
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => {
      el.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, [ref, watch]);
}
