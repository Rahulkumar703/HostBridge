import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { fitBox } from './layout';

/**
 * One grid cell whose child keeps a video shape (16:9): the child is the biggest 16:9 box that fits
 * the cell, centered, and the spare space stays empty. The size is set as CSS variables (no inline
 * style markup), so a window or sidebar change never stretches a tile tall and narrow.
 */
export function FitCell({ children }: { children: ReactNode }) {
  const cell = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outer = cell.current;
    const inner = box.current;
    if (!outer || !inner || typeof ResizeObserver === 'undefined') return;
    const apply = () => {
      const fit = fitBox(outer.clientWidth, outer.clientHeight);
      inner.style.setProperty('--fit-w', `${fit.width}px`);
      inner.style.setProperty('--fit-h', `${fit.height}px`);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(outer);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={cell} className="relative min-h-0 min-w-0">
      <div
        ref={box}
        className="absolute inset-0 m-auto h-[var(--fit-h,100%)] w-[var(--fit-w,100%)]"
      >
        {children}
      </div>
    </div>
  );
}
