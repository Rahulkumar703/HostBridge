import type { Ref } from 'react';

/** Shown over a zoomed tile: goes back to the whole picture. */
export function ResetZoomButton({
  onReset,
  percentRef,
}: {
  onReset(): void;
  percentRef: Ref<HTMLSpanElement>;
}) {
  return (
    <button
      type="button"
      onClick={onReset}
      className="pill-glass absolute top-2 left-1/2 z-10 -translate-x-1/2 gap-1 px-3 py-1 text-xs whitespace-nowrap"
    >
      Reset zoom <span ref={percentRef} />
    </button>
  );
}
