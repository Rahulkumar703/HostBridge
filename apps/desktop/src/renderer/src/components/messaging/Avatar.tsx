/** A round avatar with the first letter of a name (no images: the CSP allows none). */
export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'h-8 w-8 text-sm' : 'h-10 w-10 text-base';
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full border border-line bg-accent/15 font-semibold text-accent ${box}`}
    >
      {name.trim().slice(0, 1).toUpperCase() || '?'}
    </span>
  );
}

/** A small gold count badge ("99+" at most). Shape and number, never colour alone. */
export function CountBadge({ label }: { label: string }) {
  if (!label) return null;
  return (
    <span
      aria-hidden
      className="grid min-w-5 place-items-center rounded-full bg-accent px-1.5 text-xs font-bold text-accent-ink"
    >
      {label}
    </span>
  );
}
