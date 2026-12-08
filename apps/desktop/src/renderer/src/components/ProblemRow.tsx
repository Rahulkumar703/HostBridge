/**
 * One plain-language problem line for the subtitle box, with an optional action button.
 * It is an alert (announced once when it appears); the header status stays the only live region.
 */
import { GearIcon } from './Icons';

export function ProblemRow({
  message,
  actionLabel,
  onAction,
  className = '',
}: {
  message: string;
  actionLabel?: string;
  onAction?(): void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`alert-glass alert-glass-warn flex shrink-0 items-center justify-between gap-2 px-3 py-1.5 text-xs ${className}`}
    >
      <span className="min-w-0">{message}</span>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="btn-secondary-glass btn-sm shrink-0 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <GearIcon />
          {actionLabel}
        </button>
      )}
    </div>
  );
}
