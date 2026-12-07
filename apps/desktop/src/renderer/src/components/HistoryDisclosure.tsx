import { lazy, Suspense, useState } from 'react';
import { Skeleton } from './ui/Skeleton';

const RoomHistory = lazy(() => import('./RoomHistory'));

/** "History" button inside the owner controls; the list loads only after it is opened. */
export function HistoryDisclosure({ code }: { code: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="btn-secondary-glass justify-self-start !px-3 !py-1.5 !text-sm !font-medium"
      >
        {open ? 'Hide history' : 'History'}
      </button>
      {open && (
        <Suspense fallback={<Skeleton label="Loading history" rows={3} rowClass="h-8" />}>
          <RoomHistory code={code} api={window.hostbridge.history} />
        </Suspense>
      )}
    </div>
  );
}
