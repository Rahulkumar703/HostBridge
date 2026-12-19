import type { ReactNode } from 'react';
import { Dialog } from './Dialog';

type Props = {
  title: string;
  /** The question's detail. Long names wrap. */
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** `danger` is destructive: focus starts on the safe Cancel button. */
  tone?: 'danger' | 'primary';
  /** Working: the confirm button is disabled. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Escape and the X icon; defaults to `onCancel`. */
  onDismiss?: () => void;
};

/** The one confirmation popup, built on Dialog (role alertdialog, narrow, wraps long text). */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
  onDismiss,
}: Props) {
  const danger = tone === 'danger';
  return (
    <Dialog
      size="sm"
      role="alertdialog"
      title={title}
      onClose={onDismiss ?? onCancel}
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary-glass btn-sm"
            onClick={onCancel}
            data-autofocus={danger ? '' : undefined}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`}
            disabled={busy}
            onClick={onConfirm}
            data-autofocus={danger ? undefined : ''}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="text-sm break-words text-muted">{children}</div>
    </Dialog>
  );
}
