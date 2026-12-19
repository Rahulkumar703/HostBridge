/** One placeholder slab; the shared glass sweep comes from `skeleton-glass` (index.css). */
function Slab({ className }: { className: string }) {
  return <div aria-hidden="true" className={`skeleton-glass ${className}`} />;
}

/**
 * The home screen while the sign-in check runs: the same layout as the real screen (small label,
 * big heading, one line of help, then the join card with its label, field, hint and button), so
 * nothing jumps when the real screen appears. The label is announced; the slabs are not.
 */
export function HomeSkeleton({ label }: { label: string }) {
  return (
    <div className="-m-2 flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto p-2 [scrollbar-width:none]">
      <div
        role="status"
        aria-busy="true"
        className="m-auto grid w-full max-w-md justify-items-center gap-[clamp(0.5rem,2.5vh,1.5rem)] py-2 short:py-0"
      >
        <span className="sr-only">{label}</span>
        <Slab className="h-3 w-28 !rounded-full short:hidden" />
        <Slab className="h-[clamp(1.75rem,6vh,3rem)] w-4/5 max-w-xs" />
        <Slab className="h-4 w-full max-w-sm short:hidden" />
        <div className="glass grid w-full max-w-md gap-[clamp(0.5rem,2vh,1.25rem)] rounded-card p-[clamp(1rem,2.5vh,1.5rem)]">
          <div className="grid gap-2 short:gap-1">
            <Slab className="h-3 w-20 !rounded-full" />
            <Slab className="h-11 w-full !rounded-full" />
            <Slab className="h-3 w-3/4 !rounded-full short:hidden" />
          </div>
          <Slab className="h-11 w-full !rounded-full" />
        </div>
        <Slab className="h-11 w-full max-w-md !rounded-full" />
      </div>
    </div>
  );
}
