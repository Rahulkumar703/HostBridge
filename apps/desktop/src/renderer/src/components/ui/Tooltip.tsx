import type { ReactNode } from 'react';

interface TooltipProps {
  /** Unique id; the wrapped control sets `aria-describedby` to it. */
  id: string;
  label: string;
  children: ReactNode;
}

/**
 * CSS-only tooltip: a small glass chip above the control, shown on hover and keyboard focus.
 * No timers, no state. It has no backdrop blur and is hidden (not just transparent) when idle.
 */
export function Tooltip({ id, label, children }: TooltipProps) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span
        role="tooltip"
        id={id}
        className="glass-popover pointer-events-none invisible absolute bottom-full left-1/2 z-50 mb-3 -translate-x-1/2 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-fg opacity-0 transition-opacity duration-150 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        {label}
      </span>
    </span>
  );
}
