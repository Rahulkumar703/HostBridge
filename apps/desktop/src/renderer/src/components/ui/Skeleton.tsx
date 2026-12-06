type Props = {
  /** Text shown to screen readers while the skeleton is on screen. */
  label: string;
  /** Rows of placeholder (default 3). */
  rows?: number;
  /** Tailwind height class per row (default h-12). */
  rowClass?: string;
};

/** Glass placeholder shaped like the content that is loading. The label is announced, the slabs are not. */
export function Skeleton({ label, rows = 3, rowClass = 'h-12' }: Props) {
  return (
    <div role="status" aria-busy="true" className="grid gap-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden="true" className={`skeleton-glass w-full ${rowClass}`} />
      ))}
    </div>
  );
}
