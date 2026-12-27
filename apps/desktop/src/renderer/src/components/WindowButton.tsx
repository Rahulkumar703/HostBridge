import type { ReactNode } from 'react';

/** A button at the right end of a title bar: the same in the main and the browser's own window. */
export function WindowButton({
  label,
  title = label,
  danger = false,
  onClick,
  children,
}: {
  label: string;
  title?: string;
  /** Red under the mouse: it closes. */
  danger?: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={title}
      className={`titlebar-nodrag grid h-full w-12 place-items-center text-muted transition-colors ${danger ? 'hover:bg-danger hover:text-bg' : 'hover:bg-fg/10 hover:text-fg'}`}
    >
      {children}
    </button>
  );
}
