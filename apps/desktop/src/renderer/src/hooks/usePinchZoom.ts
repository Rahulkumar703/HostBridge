import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

const MAX_ZOOM = 5;
/** Pixels of movement after which a press is a drag, not a click. */
const DRAG_PX = 4;

type Point = { x: number; y: number };
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Where one axis may be moved to: the picture (letterboxed inside the box) never leaves a gap at
 * an edge, and stays centred while it is still narrower than the box.
 */
function limit(move: number, zoom: number, box: number, picture: number): number {
  const margin = (box - picture) / 2;
  if (picture * zoom <= box) return (box - picture * zoom) / 2 - margin * zoom;
  return clamp(move, box - (margin + picture) * zoom, -margin * zoom);
}

/**
 * Zoom and pan of a video tile: touchpad pinch (a wheel event with ctrl), two fingers, scrolling
 * or dragging while zoomed, double-click to reset. The layer is moved through the CSSOM (CSP), and
 * the tile re-renders only when it starts or stops being zoomed.
 */
export function usePinchZoom(
  figure: RefObject<HTMLElement | null>,
  enabled: boolean,
  resetKey: unknown,
) {
  const layer = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement | null>(null);
  const view = useRef({ zoom: 1, x: 0, y: 0 });
  const [zoomed, setZoomed] = useState(false);

  const apply = useCallback(() => {
    const el = layer.current;
    const box = figure.current?.getBoundingClientRect();
    const now = view.current;
    if (label.current) label.current.textContent = `${Math.round(now.zoom * 100)}%`;
    setZoomed(now.zoom > 1);
    if (!el) return;
    if (now.zoom <= 1 || !box) {
      el.style.removeProperty('transform');
      return;
    }
    const video = el.querySelector('video');
    const fit =
      video && video.videoWidth > 0 && video.videoHeight > 0
        ? Math.min(box.width / video.videoWidth, box.height / video.videoHeight)
        : 0;
    now.x = limit(now.x, now.zoom, box.width, fit ? video!.videoWidth * fit : box.width);
    now.y = limit(now.y, now.zoom, box.height, fit ? video!.videoHeight * fit : box.height);
    el.style.transform = `translate(${now.x}px, ${now.y}px) scale(${now.zoom})`;
  }, [figure]);

  const reset = useCallback(() => {
    view.current = { zoom: 1, x: 0, y: 0 };
    apply();
  }, [apply]);

  useLayoutEffect(() => reset(), [reset, resetKey]);

  useEffect(() => {
    const el = figure.current;
    if (!el || !enabled) return;
    const inside = (clientX: number, clientY: number): Point => {
      const box = el.getBoundingClientRect();
      return { x: clientX - box.left, y: clientY - box.top };
    };
    const zoomAt = (point: Point, factor: number) => {
      const now = view.current;
      const zoom = clamp(now.zoom * factor, 1, MAX_ZOOM);
      const ratio = zoom / now.zoom;
      view.current = {
        zoom,
        x: point.x - (point.x - now.x) * ratio,
        y: point.y - (point.y - now.y) * ratio,
      };
      apply();
    };
    const pan = (dx: number, dy: number) => {
      view.current.x += dx;
      view.current.y += dy;
      apply();
    };

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) {
        // A touchpad sends many small steps, a mouse wheel one large one: limited per event.
        event.preventDefault(); // or the whole page would zoom
        zoomAt(inside(event.clientX, event.clientY), Math.exp(-clamp(event.deltaY, -25, 25) / 100));
      } else if (view.current.zoom > 1) {
        event.preventDefault();
        pan(-event.deltaX, -event.deltaY);
      }
    };

    const fingers = new Map<number, Point>();
    let drag: { id: number; from: Point; last: Point; moved: boolean } | null = null;
    /** The click that ends a drag must not reach the tile's own buttons. */
    let swallow = false;
    const spread = () => {
      const [a, b] = [...fingers.values()] as [Point, Point];
      return {
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        middle: inside((a.x + b.x) / 2, (a.y + b.y) / 2),
      };
    };

    const onMove = (event: PointerEvent) => {
      const point = { x: event.clientX, y: event.clientY };
      if (fingers.has(event.pointerId)) {
        const before = fingers.size === 2 ? spread() : null;
        fingers.set(event.pointerId, point);
        if (before) {
          const after = spread();
          swallow = true;
          if (before.distance > 0) zoomAt(after.middle, after.distance / before.distance);
          return;
        }
      }
      if (!drag || drag.id !== event.pointerId) return;
      if (!drag.moved && Math.hypot(point.x - drag.from.x, point.y - drag.from.y) <= DRAG_PX)
        return;
      drag.moved = true;
      swallow = true;
      pan(point.x - drag.last.x, point.y - drag.last.y);
      drag.last = point;
    };
    const onUp = (event: PointerEvent) => {
      fingers.delete(event.pointerId);
      if (drag?.id === event.pointerId) drag = null;
      if (drag || fingers.size > 0) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      swallow = false;
      const point = { x: event.clientX, y: event.clientY };
      if (event.pointerType === 'touch') fingers.set(event.pointerId, point);
      if (view.current.zoom > 1 && fingers.size < 2) {
        drag = { id: event.pointerId, from: point, last: point, moved: false };
      }
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    };
    const onClick = (event: MouseEvent) => {
      if (!swallow) return;
      swallow = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const onDoubleClick = () => {
      if (view.current.zoom > 1) reset();
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('click', onClick, true);
    el.addEventListener('dblclick', onDoubleClick);
    // The box changes size (full window, a resized app): stay inside the new edges.
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => apply());
    observer?.observe(el);
    return () => {
      observer?.disconnect();
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('click', onClick, true);
      el.removeEventListener('dblclick', onDoubleClick);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [figure, enabled, apply, reset]);

  /** For the percent text in the reset button. */
  const percent = useCallback((node: HTMLSpanElement | null) => {
    label.current = node;
    if (node) node.textContent = `${Math.round(view.current.zoom * 100)}%`;
  }, []);

  return { layer, zoomed, reset, percent };
}
