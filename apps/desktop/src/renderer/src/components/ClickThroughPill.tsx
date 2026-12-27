/** Clicks go to the window behind, and the key that ends it: the same in both title bars. */
export function ClickThroughPill({ keyName }: { keyName: string }) {
  return (
    <span
      aria-live="polite"
      className="pill-glass ml-2 min-w-0 gap-1.5 px-2.5 py-0 text-xs text-accent"
    >
      <span className="truncate">Clicks pass through · {keyName} to turn off</span>
    </span>
  );
}
