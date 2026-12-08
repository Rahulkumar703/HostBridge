import { useId, type ReactNode } from 'react';
import { useDialog } from '../../hooks/useDialog';
import { CloseIcon } from '../Icons';
import { GlassPanel } from './GlassPanel';

type Props = {
  title: string;
  onClose: () => void;
  /** Optional left navigation (tabs). */
  nav?: ReactNode;
  /** Optional footer (actions). */
  footer?: ReactNode;
  closeLabel?: string;
  children: ReactNode;
};

/** Modal shell: dimmed backdrop, glass panel, Tab kept inside, Escape closes, focus returns. */
export function Dialog({ title, onClose, nav, footer, closeLabel = 'Close', children }: Props) {
  const titleId = useId();
  const { ref, props } = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-scrim/60 p-3 short:p-2">
      <GlassPanel
        strong
        className="flex max-h-full min-h-0 w-full max-w-3xl flex-col overflow-hidden"
      >
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="flex min-h-0 flex-1 flex-col outline-none"
          {...props}
        >
          <header className="flex items-center justify-between gap-3 px-5 py-3 short:py-2">
            <h2 id={titleId} className="text-lg font-semibold">
              {title}
            </h2>
            <button type="button" className="btn-secondary-glass btn-sm" onClick={onClose}>
              <CloseIcon />
              {closeLabel}
            </button>
          </header>
          <div className="flex min-h-0 flex-1">
            {nav ? <div className="shrink-0 px-3 py-2">{nav}</div> : null}
            <div className="min-w-0 flex-1 overflow-y-auto px-6 py-4 short:py-3">{children}</div>
          </div>
          {footer ? <footer className="flex justify-end gap-2 px-5 py-3">{footer}</footer> : null}
        </div>
      </GlassPanel>
    </div>
  );
}
