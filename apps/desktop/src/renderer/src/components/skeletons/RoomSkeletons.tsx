/** One placeholder slab; the shared glass sweep comes from `skeleton-glass` (index.css). */
function Slab({ className }: { className: string }) {
  return <div aria-hidden="true" className={`skeleton-glass ${className}`} />;
}

function Status({
  label,
  className,
  children,
}: {
  label: string;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** My rooms list: room cards with code, expiry line and Join / Controls / End buttons. */
export function MyRoomsSkeleton({ label }: { label: string }) {
  return (
    <Status label={label} className="grid gap-3">
      {[0, 1].map((i) => (
        <div key={i} className="grid gap-3 row-glass rounded-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid gap-2">
              <Slab className="h-4 w-28 !rounded-full" />
              <Slab className="h-3 w-24 !rounded-full" />
            </div>
            <div className="flex items-center gap-2">
              <Slab className="h-8 w-20 !rounded-full" />
              <Slab className="h-8 w-28 !rounded-full" />
              <Slab className="h-8 w-16 !rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </Status>
  );
}

/** Saved meetings of a room: rows with a date on the left and a summary on the right, then the delete button. */
export function MeetingListSkeleton({ label }: { label: string }) {
  return (
    <Status label={label} className="grid gap-2">
      <div className="grid gap-1.5">
        {['w-32', 'w-36', 'w-28'].map((w, i) => (
          <div
            key={i}
            className="row-glass flex items-center justify-between gap-x-3 rounded-field px-3 py-2"
          >
            <Slab className={`h-4 ${w} !rounded-full`} />
            <Slab className="h-3 w-40 !rounded-full" />
          </div>
        ))}
      </div>
      <Slab className="h-8 w-40 !rounded-full" />
    </Status>
  );
}

/** One meeting open in the dialog: avatar circle plus text lines, and an answer card. */
export function MeetingLinesSkeleton({ label }: { label: string }) {
  return (
    <Status label={label} className="grid gap-2">
      {['w-3/4', 'w-1/2'].map((w, i) => (
        <div key={i} className="flex gap-2">
          <Slab className="mt-0.5 size-7 shrink-0 !rounded-full" />
          <div className="grid flex-1 gap-1.5">
            <Slab className="h-3 w-24 !rounded-full" />
            <Slab className={`h-4 ${w} !rounded-full`} />
          </div>
        </div>
      ))}
      <div className="answer-glass grid gap-1.5 px-3 py-2">
        <Slab className="h-3 w-28 !rounded-full" />
        <Slab className="h-5 w-full !rounded-full" />
        <Slab className="h-5 w-2/3 !rounded-full" />
      </div>
    </Status>
  );
}

/** People in a room: initial circle, name and a round remove button. */
export function PeopleRowsSkeleton({ label }: { label: string }) {
  return (
    <Status label={label} className="grid gap-1.5">
      {['w-28', 'w-20'].map((w, i) => (
        <div key={i} className="flex items-center gap-2">
          <Slab className="size-7 shrink-0 !rounded-full" />
          <div className="flex-1">
            <Slab className={`h-4 ${w} !rounded-full`} />
          </div>
          <Slab className="size-8 shrink-0 !rounded-full" />
        </div>
      ))}
    </Status>
  );
}

/** Share picker grid: screen/window cards with a 16:9 preview and a name line, in the real grid. */
export function SourceGridSkeleton({ label }: { label: string }) {
  return (
    <Status label={label} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="grid w-full gap-2 row-glass rounded-field p-2">
          <Slab className="aspect-video w-full !rounded-lg" />
          <Slab className="mx-1 h-4 w-2/3 !rounded-full" />
        </div>
      ))}
    </Status>
  );
}
