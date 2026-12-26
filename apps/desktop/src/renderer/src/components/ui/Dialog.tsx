import { useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDialog } from '../../hooks/useDialog';
import { useRegisterOverlay } from '../../hooks/useOverlayOpen';
import { CloseIcon } from '../Icons';
import { GlassPanel } from './GlassPanel';

export type DialogSize = 'sm' | 'md' | 'lg' | 'xl';

const WIDTH: Record<DialogSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-3xl',
  lg: 'max-w-3xl',
  xl: 'max-w-4xl',
};

type Props = {
  /** The accessible name; also the visible heading unless `bare`. */
  title: string;
  onClose: () => void;
  /** Optional left navigation (tabs). */
  nav?: ReactNode;
  /** Optional footer (actions). */
  footer?: ReactNode;
  closeLabel?: string;
  /** Panel width: `sm` for confirmations, `xl` for Settings. */
  size?: DialogSize;
  /** `alertdialog` for a question that needs an answer. */
  role?: 'dialog' | 'alertdialog';
  /** Small label above the title. */
  eyebrow?: string;
  /** A click on the dimmed area closes the dialog (off by default). */
  backdropClose?: boolean;
  /**
   * No header, padding or scrolling of its own: the children lay out the whole panel (Settings) and
   * place a `DialogClose` themselves.
   */
  bare?: boolean;
  children: ReactNode;
};

/** The one close icon button of every modal. */
export function DialogClose({
  onClose,
  label = 'Close',
  className = '',
}: {
  onClose: () => void;
  label?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label={label}
      title={label}
      className={`ctl-glass h-10 w-10 shrink-0 ${className}`}
    >
      <CloseIcon />
    </button>
  );
}

/**
 * The single modal shell: dimmed backdrop, glass panel, Tab kept inside, Escape closes, focus
 * returns. It is drawn into document.body (a portal) below the title bar, so it always covers the
 * app, also when opened from inside the sidebar (whose glass blur would otherwise make `fixed`
 * relative to the sidebar). Every popup in the app uses it, directly or through ConfirmDialog.
 */
export function Dialog({
  title,
  onClose,
  nav,
  footer,
  closeLabel = 'Close',
  size = 'md',
  role = 'dialog',
  eyebrow,
  backdropClose = false,
  bare = false,
  children,
}: Props) {
  const titleId = useId();
  useRegisterOverlay();
  const { ref, props } = useDialog<HTMLDivElement>(onClose);
  return createPortal(
    <div
      onMouseDown={
        backdropClose
          ? (event) => {
              if (event.target === event.currentTarget) onClose();
            }
          : undefined
      }
      className="fixed inset-x-0 top-9 bottom-0 z-50 grid place-items-center bg-scrim/60 p-3 short:p-2"
    >
      <GlassPanel
        strong
        className={`flex max-h-full min-h-0 w-full animate-rise flex-col overflow-hidden ${WIDTH[size]}`}
      >
        <div
          ref={ref}
          role={role}
          aria-modal="true"
          {...(bare ? { 'aria-label': title } : { 'aria-labelledby': titleId })}
          className="flex min-h-0 flex-1 flex-col outline-none"
          {...props}
        >
          {bare ? (
            children
          ) : (
            <>
              <header className="flex items-center justify-between gap-3 px-5 py-3 short:py-2">
                <div className="min-w-0">
                  {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
                  <h2 id={titleId} className="text-lg font-semibold break-words">
                    {title}
                  </h2>
                </div>
                <DialogClose onClose={onClose} label={closeLabel} />
              </header>
              <div className="flex min-h-0 flex-1">
                {nav ? <div className="shrink-0 px-3 py-2">{nav}</div> : null}
                <div className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-6 py-4 short:py-3 [scrollbar-width:none]">
                  {children}
                </div>
              </div>
              {footer ? (
                <footer className="flex flex-wrap justify-end gap-2 px-5 py-3">{footer}</footer>
              ) : null}
            </>
          )}
        </div>
      </GlassPanel>
    </div>,
    document.body,
  );
}
