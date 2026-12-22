import { CloseIcon, SendIcon, TrashIcon } from '../Icons';

/** Top bar of select mode: how many are chosen, then Forward, Delete and Cancel. */
export function SelectionBar({
  count,
  forwardBlock,
  onForward,
  onDelete,
  onCancel,
}: {
  count: number;
  /** Why Forward is off (a call invitation is chosen), or null. */
  forwardBlock: string | null;
  onForward(): void;
  onDelete(): void;
  onCancel(): void;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Selected messages"
      className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2"
    >
      <p role="status" className="min-w-0 flex-1 text-sm font-semibold">
        {count} selected
        {forwardBlock && count > 0 ? (
          <span className="block text-xs font-normal text-muted">{forwardBlock}</span>
        ) : null}
      </p>
      <button
        type="button"
        disabled={count === 0 || forwardBlock !== null}
        onClick={onForward}
        className="btn-secondary-glass btn-sm"
      >
        <SendIcon />
        Forward
      </button>
      <button
        type="button"
        disabled={count === 0}
        onClick={onDelete}
        className="btn-secondary-glass btn-sm"
      >
        <TrashIcon />
        Delete
      </button>
      <button type="button" onClick={onCancel} className="btn-secondary-glass btn-sm">
        <CloseIcon />
        Cancel
      </button>
    </div>
  );
}
