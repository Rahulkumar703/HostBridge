/**
 * Glass progress bar. Determinate (percent 0 to 100, native <progress> so no inline style is
 * needed) or indeterminate (a sweeping glass slab) when `percent` is omitted.
 */
export function ProgressBar({ label, percent }: { label: string; percent?: number }) {
  if (percent === undefined) {
    return (
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        className="skeleton-glass h-2.5 w-full rounded-full"
      />
    );
  }
  const value = Math.min(100, Math.max(0, Math.round(percent)));
  return (
    <div className="flex items-center gap-3">
      <progress
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        max={100}
        value={value}
        className="progress-glass flex-1"
      />
      <span className="w-10 text-right text-sm tabular-nums text-muted">{value}%</span>
    </div>
  );
}
