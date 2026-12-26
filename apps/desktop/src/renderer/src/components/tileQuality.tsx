import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import { VIEWER_QUALITIES, VIEWER_QUALITY_LABEL, type ViewerQuality } from '@hostbridge/shared';
import { useRegisterOverlay } from '../hooks/useOverlayOpen';
import type { CallQuality, QualitySnapshot } from '../realtime/callQuality';
import { subscribeStatsClock } from '../realtime/statsClock';
import type { AttachableTrack } from '../realtime/types';
import {
  effectiveViewerQuality,
  formatStats,
  tileChoice,
  tileKey,
  type TileSource,
} from '../realtime/videoQuality';
import { SlidersIcon } from './Icons';

/** The call's quality store, for the tiles. Absent (null): no quality menu, no requests. */
export const QualityContext = createContext<CallQuality | null>(null);

const NO_SUBSCRIBE = () => () => undefined;
const EMPTY: QualitySnapshot = {
  camera: 'auto',
  screen: 'standard',
  screenNext: false,
  viewer: 'auto',
  tiles: {},
};
const EMPTY_SNAPSHOT = () => EMPTY;

export interface TileQualityFacts {
  visible: boolean;
  compact: boolean;
  maximized: boolean;
  /** Your own tile: nothing to receive, so nothing is requested. */
  isLocal: boolean;
}

/**
 * The tile's quality choice, and the request for the layer it needs: tiles nobody sees and small
 * thumbnails ask for Low, the large tile for what the viewer chose (see effectiveViewerQuality).
 */
export function useTileQuality(
  source: TileSource,
  participantId: string,
  track: AttachableTrack | null,
  facts: TileQualityFacts,
) {
  const quality = useContext(QualityContext);
  const snap = useSyncExternalStore(
    quality?.subscribe ?? NO_SUBSCRIBE,
    quality?.getSnapshot ?? EMPTY_SNAPSHOT,
  );
  const key = tileKey(source, participantId);
  const own = snap.tiles[key] ?? null;
  const choice = tileChoice(snap.viewer, snap.tiles, key);
  const wanted = effectiveViewerQuality(choice, facts);
  const requestable = !!quality && !facts.isLocal && track !== null;
  useEffect(() => {
    if (requestable && quality) quality.request(participantId, source, wanted);
  }, [quality, requestable, participantId, source, wanted, track]);
  return {
    enabled: !!quality && !facts.isLocal,
    choice,
    own,
    set: (value: ViewerQuality | null) => quality?.setTile(key, value),
  };
}

/** A small hover menu on a remote tile: Default (global), Auto, Low, Medium, High. */
export function TileQualityMenu({
  name,
  own,
  choice,
  onSet,
  className,
}: {
  name: string;
  own: ViewerQuality | null;
  choice: ViewerQuality;
  onSet(value: ViewerQuality | null): void;
  /** Position classes (the tile decides where its buttons sit). */
  className: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useRegisterOverlay(open);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const items: Array<{ id: string; label: string; value: ViewerQuality | null }> = [
    { id: 'default', label: `Default (${VIEWER_QUALITY_LABEL[choice]})`, value: null },
    ...VIEWER_QUALITIES.map((q) => ({ id: q, label: VIEWER_QUALITY_LABEL[q], value: q })),
  ];
  return (
    <div ref={root} className={`absolute z-10 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Video quality for ${name}`}
        title="How sharp you see this video"
        className={`!h-9 !w-9 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 ${own ? 'ctl-glass-on opacity-100' : 'ctl-glass opacity-0'} ${open ? '!opacity-100' : ''}`}
      >
        <SlidersIcon />
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={`Video quality for ${name}`}
          className="glass-strong absolute top-full right-0 mt-1 grid min-w-40 gap-0.5 rounded-field p-1"
        >
          {items.map((item) => {
            const on = item.value === own;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                onClick={() => {
                  onSet(item.value);
                  setOpen(false);
                }}
                className={`rounded-full px-3 py-1.5 text-left text-sm ${on ? 'gold-glass font-semibold text-accent-ink' : 'text-muted hover:text-fg'}`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Reads "1280x720@30" from the picture being shown and the track's own settings. */
export function readTileStats(
  video: HTMLVideoElement | null,
  track: AttachableTrack | null,
): string | null {
  if (!video) return null;
  const fps = track?.mediaStreamTrack?.getSettings?.().frameRate;
  return formatStats(video.videoWidth, video.videoHeight, fps);
}

/**
 * A tiny "resolution@fps" chip. It reads every 2 seconds from the one shared clock, and only
 * while `active` (the tile is on screen and the window is shown), so a hidden window runs no timer.
 */
export function StatsChip({
  videoRef,
  track,
  active,
  className = '',
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  track: AttachableTrack | null;
  active: boolean;
  className?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (!active || !track) {
      setText(null);
      return;
    }
    const read = () => setText(readTileStats(videoRef.current, track));
    read();
    return subscribeStatsClock(read);
  }, [active, track, videoRef]);
  if (!text) return null;
  return (
    <span
      role="img"
      aria-label={`Video size ${text}`}
      title="Video size and frame rate"
      className={`pill-glass pointer-events-none absolute z-[7] !px-2 !py-0.5 text-xs tabular-nums text-muted ${className}`}
    >
      {text}
    </span>
  );
}
