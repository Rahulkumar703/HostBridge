import type { ReactNode } from 'react';

type Props = { children: ReactNode; tone?: 'info' | 'error' };

/** Short message announced politely. The text carries the meaning, not the colour. */
export function Toast({ children, tone = 'info' }: Props) {
  return (
    <div
      role="status"
      className={`glass-strong rounded-full px-4 py-2 text-sm ${tone === 'error' ? 'border-danger/50 bg-danger/20' : ''}`}
    >
      {tone === 'error' ? <strong className="mr-1">Problem:</strong> : null}
      {children}
    </div>
  );
}
