import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { CaptionDrag, CaptionRow, CaptionView } from '@hostbridge/shared';
import { useCaptionMirror } from '../hooks/useCaptionMirror';
import { CaptionRows } from './CaptionRows';

/** Default distance from the bottom edge, and the room ChatGPT's message box needs. */
const BOTTOM_PX = 4;
export const RAISED_PX = 98;
const KEY_STEP_PX = 16;

export interface CaptionsProps {
  rows: CaptionRow[];
  compact: boolean;
  /** 0 bottom to 1 top; null is the default place near the bottom. */
  position: number | null;
  /** The person moved them: save the new place. */
  onMove(position: number): void;
  /** Move them to a window of their own; brings the button for it. */
  onDetach?(): void;
  /** Keep the default place above ChatGPT's message box. */
  raised?: boolean;
  /** Cover the window below the title bar (a full-window tile) instead of the parent. */
  full?: boolean;
  /** Browser mode: the website covers these, so main draws them over it. */
  mirror?: boolean;
  setCaptions?(captions: CaptionView): void;
  onCaptionDrag?(listener: (drag: CaptionDrag) => void): () => void;
}

/** Captions floating over the bottom of the main area. They take no room; drag them up or down. */
export function Captions({
  rows,
  compact,
  position,
  onMove,
  onDetach,
  raised = false,
  full = false,
  mirror = false,
  setCaptions,
  onCaptionDrag,
}: CaptionsProps) {
  const area = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const block = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(position);
  const at = useRef(current);
  const moved = useRef(false);
  const lastY = useRef<number | null>(null);

  useEffect(() => {
    if (moved.current) return;
    at.current = position;
    setCurrent(position);
  }, [position]);

  // Set through the CSSOM (CSP: no style attribute). The block's own height is taken into account
  // by the percentage shift, so 0 and 1 are exactly the two edges.
  useLayoutEffect(() => {
    const el = place.current;
    if (!el) return;
    const down = current === null ? 100 : (1 - current) * 100;
    el.style.top =
      current === null ? `calc(100% - ${raised ? RAISED_PX : BOTTOM_PX}px)` : `${down}%`;
    el.style.setProperty('translate', `-50% -${down}%`);
  }, [current, raised]);

  const schedule = useCaptionMirror(
    area,
    block,
    { rows, compact, on: mirror, canDetach: onDetach !== undefined },
    setCaptions,
  );
  useLayoutEffect(schedule, [schedule, current]);

  function moveBy(dy: number) {
    const outer = area.current?.getBoundingClientRect();
    const inner = place.current?.getBoundingClientRect();
    if (!outer || !inner || dy === 0) return;
    const range = outer.height - inner.height;
    if (range <= 0) return;
    const from = at.current ?? 1 - (inner.top - outer.top) / range;
    at.current = Math.min(1, Math.max(0, from - dy / range));
    moved.current = true;
    setCurrent(at.current);
  }
  function finish() {
    lastY.current = null;
    if (!moved.current || at.current === null) return;
    moved.current = false;
    onMove(at.current);
  }

  // Drags made on the view over the website move these the same way.
  const drag = useRef({ moveBy, finish });
  drag.current = { moveBy, finish };
  useEffect(
    () =>
      onCaptionDrag?.(({ dy, done }) => {
        drag.current.moveBy(dy);
        if (done) drag.current.finish();
      }),
    [onCaptionDrag],
  );

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    lastY.current = event.clientY;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (lastY.current === null) return;
    moveBy(event.clientY - lastY.current);
    lastY.current = event.clientY;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    moveBy(event.key === 'ArrowUp' ? -KEY_STEP_PX : KEY_STEP_PX);
    finish();
  };

  return (
    <div
      ref={area}
      className={`pointer-events-none z-[35] ${full ? 'fixed inset-x-0 top-(--title-bar) bottom-0' : 'absolute inset-0'}`}
    >
      <div ref={place} className="absolute left-1/2 w-[min(90%,48rem)]">
        <div
          ref={block}
          role="group"
          aria-label="Captions"
          data-testid="captions"
          hidden={rows.length === 0}
          tabIndex={mirror ? -1 : 0}
          title="Drag, or use the up and down arrows, to move the captions"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finish}
          onPointerCancel={finish}
          onKeyDown={onKeyDown}
          className="pointer-events-auto mx-auto w-fit max-w-full cursor-ns-resize touch-none rounded-lg"
        >
          <CaptionRows
            rows={rows}
            compact={compact}
            {...(onDetach ? { button: 'detach', onButton: onDetach, buttonFocus: !mirror } : {})}
          />
        </div>
      </div>
    </div>
  );
}
