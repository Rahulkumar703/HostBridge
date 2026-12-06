import type { ReactNode } from 'react';

interface IconFieldProps {
  /** An icon from Icons.tsx. Decorative: the input keeps its own label. */
  icon: ReactNode;
  /** True while the input is empty: the icon is dimmed until there is text or focus. */
  empty?: boolean;
  className?: string;
  /** The input (with class `field-glass`), plus anything positioned on its right. */
  children: ReactNode;
}

/** Puts a leading icon inside a text field. The icon never takes clicks or focus. */
export function IconField({ icon, empty = false, className = '', children }: IconFieldProps) {
  return (
    <div className={`group relative min-w-0 [&_input]:pl-11 ${className}`}>
      <span
        aria-hidden
        className={`pointer-events-none absolute top-1/2 left-3.5 grid -translate-y-1/2 place-items-center transition-colors group-focus-within:text-fg [&_svg]:size-5 ${empty ? 'text-muted/60' : 'text-muted'}`}
      >
        {icon}
      </span>
      {children}
    </div>
  );
}
