import { useState } from 'react';
import { Dialog } from '../ui/Dialog';
import { TrashIcon } from '../Icons';

/**
 * Asks how to delete: "Delete for me" hides on this PC only; "Delete for everyone" (only when every
 * chosen message is your own text or subtitle message) replaces it with "This message was deleted"
 * for everyone and cannot be undone.
 */
export function DeleteMessagesDialog({
  count,
  everyoneAllowed,
  onForMe,
  onForEveryone,
  onClose,
}: {
  count: number;
  /** Every chosen message is yours and can be removed for everyone. */
  everyoneAllowed: boolean;
  onForMe(): void;
  /** Resolves true when all were deleted; the dialog closes then, else it shows the problem. */
  onForEveryone(): Promise<boolean>;
  onClose(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const what = count === 1 ? 'this message' : `these ${count} messages`;

  async function everyone() {
    setBusy(true);
    setFailed(false);
    const ok = await onForEveryone();
    setBusy(false);
    if (!ok) setFailed(true);
  }

  return (
    <Dialog
      size="sm"
      role="alertdialog"
      title={count === 1 ? 'Delete message?' : `Delete ${count} messages?`}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="btn-secondary-glass btn-sm"
            onClick={onClose}
            data-autofocus=""
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-secondary-glass btn-sm"
            disabled={busy}
            onClick={onForMe}
          >
            Delete for me
          </button>
          {everyoneAllowed && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={busy}
              onClick={() => void everyone()}
            >
              <TrashIcon />
              Delete for everyone
            </button>
          )}
        </>
      }
    >
      <div className="grid gap-2 text-sm break-words text-muted">
        <p>
          <strong className="text-fg">Delete for me</strong> hides {what} on this PC only. Other
          people still see {count === 1 ? 'it' : 'them'}.
        </p>
        {everyoneAllowed ? (
          <p>
            <strong className="text-fg">Delete for everyone</strong> removes {what} for everyone in
            this chat. They will see &ldquo;This message was deleted&rdquo;. This cannot be undone.
          </p>
        ) : (
          <p>You can only delete for everyone messages that you sent yourself.</p>
        )}
        {failed && (
          <p role="alert" className="alert-glass px-3 py-2 text-fg">
            Could not delete for everyone. Check your connection and try again.
          </p>
        )}
      </div>
    </Dialog>
  );
}
