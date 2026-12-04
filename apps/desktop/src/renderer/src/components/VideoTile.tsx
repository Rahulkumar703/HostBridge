import { useEffect, useRef } from 'react';
import type { ParticipantView } from '../realtime/types';
import { ExpandIcon, PinIcon, ScreenIcon } from './Icons';

/** Fills the window below the title bar with no border, radius or chrome while maximized. */
const MAXIMIZED = 'fixed inset-x-0 top-9 bottom-0 z-30 !rounded-none !border-0 bg-black';

function PinButton({
  name,
  pinned,
  onToggle,
}: {
  name: string;
  pinned: boolean;
  onToggle(): void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={pinned}
      aria-label={pinned ? `Unpin ${name}` : `Pin ${name}`}
      title={pinned ? 'Unpin' : 'Pin to the big tile'}
      className={`absolute top-2 right-12 z-10 grid h-9 w-9 place-items-center rounded-full backdrop-blur transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 ${pinned ? 'bg-accent text-accent-ink opacity-100' : 'bg-black/60 text-fg opacity-0'}`}
    >
      <PinIcon off={pinned} />
    </button>
  );
}

function ExpandButton({ maximized, onToggle }: { maximized: boolean; onToggle(): void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={maximized ? 'Exit full window' : 'Full window'}
      title={maximized ? 'Exit full window' : 'Full window'}
      className="absolute top-2 right-2 z-10 grid h-9 w-9 place-items-center rounded-full bg-black/60 text-fg opacity-0 backdrop-blur transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
    >
      <ExpandIcon shrink={maximized} />
    </button>
  );
}

export function VideoTile({
  participant,
  compact = false,
  maximized = false,
  onToggleMaximize,
  share,
  hideLabel = false,
  pin,
}: {
  participant: ParticipantView;
  /** Shows a Pin button (hover) that puts this person on the big tile. */
  pin?: { pinned: boolean; onToggle(): void };
  /** The name label is not shown while the view is locked. */
  hideLabel?: boolean;
  maximized?: boolean;
  onToggleMaximize?: () => void;
  /** Small square tile for the strip under a pinned screen share. */
  compact?: boolean;
  /** Set when this person is sharing: clicking the tile pins (or unpins) their screen. */
  share?: { watching: boolean; onToggle(): void };
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const track = participant.videoTrack;

  useEffect(() => {
    const element = videoRef.current;
    if (!element || !track) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);

  // Your own tile starts with "Your video", which no label of someone else can start with, so a
  // participant cannot pass as you to a screen reader by putting "(you)" in their name.
  const label = participant.isLocal
    ? `Your video, ${participant.name}`
    : `Video of ${participant.name}`;

  return (
    <figure
      aria-label={label}
      className={`group card overflow-hidden rounded-[1.25rem] ${maximized ? MAXIMIZED : `relative ${compact ? 'h-24 w-full shrink-0' : 'h-full min-h-0 w-full'}`}`}
    >
      {track ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={participant.isLocal}
          className={`h-full w-full object-cover ${participant.isLocal ? '-scale-x-100' : ''}`}
        />
      ) : (
        <div className="flex h-full items-center justify-center" aria-hidden>
          <span
            className={`grid place-items-center rounded-full bg-accent font-semibold text-accent-ink shadow-glow ${compact ? 'h-12 w-12 text-xl' : 'h-24 w-24 text-4xl'}`}
          >
            {participant.name.slice(0, 1).toUpperCase()}
          </span>
        </div>
      )}
      {share && !maximized && (
        <>
          <button
            type="button"
            onClick={share.onToggle}
            aria-pressed={share.watching}
            aria-label={
              share.watching
                ? `Hide ${participant.name}'s screen`
                : `Watch ${participant.name}'s screen`
            }
            title={share.watching ? 'Hide this screen' : 'Show this screen'}
            className="absolute inset-0 z-[5] cursor-pointer rounded-[1.25rem]"
          />
          <span
            aria-hidden
            className={`pointer-events-none absolute top-2 left-2 z-[6] flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ${share.watching ? 'bg-accent text-accent-ink' : 'bg-black/70 text-accent'}`}
          >
            <ScreenIcon />
            {compact ? '' : share.watching ? 'Showing' : 'Sharing'}
          </span>
        </>
      )}
      {pin && <PinButton name={participant.name} pinned={pin.pinned} onToggle={pin.onToggle} />}
      {onToggleMaximize && <ExpandButton maximized={maximized} onToggle={onToggleMaximize} />}
      {!hideLabel && (
        <figcaption
          className={`absolute rounded-full bg-black/60 font-medium backdrop-blur ${compact ? 'right-2 bottom-2 left-2 truncate px-2 py-0.5 text-xs' : 'bottom-3 left-3 px-3 py-1 text-sm'}`}
        >
          {participant.name}
          {/* "(you)" is its own styled element, so another person cannot fake it with their name. */}
          {participant.isLocal && <span className="ml-1 text-muted">(you)</span>}
        </figcaption>
      )}
    </figure>
  );
}

/** Plays a remote participant's audio. Renders nothing visible. */
export function RemoteAudio({ participant }: { participant: ParticipantView }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const track = participant.audioTrack;

  useEffect(() => {
    const element = audioRef.current;
    if (!element || !track) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);

  return track ? <audio ref={audioRef} autoPlay data-testid={`audio-${participant.id}`} /> : null;
}

/** A watched screen share. Only rendered while the viewer chose Watch, so nothing is decoded otherwise. */
export function ShareTile({
  participant,
  onUnwatch,
  maximized = false,
  showControls = true,
  onToggleMaximize,
}: {
  participant: ParticipantView;
  onUnwatch(): void;
  /** The text button fades with the control bar (false while idle). */
  showControls?: boolean;
  maximized?: boolean;
  onToggleMaximize?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const track = participant.shareTrack;

  useEffect(() => {
    const element = videoRef.current;
    if (!element || !track) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);

  return (
    <figure
      aria-label={`Screen share of ${participant.name}`}
      className={`group card overflow-hidden rounded-[1.25rem] ${maximized ? MAXIMIZED : 'relative h-full min-h-0 w-full'}`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`h-full w-full ${maximized ? 'object-cover' : 'object-contain'}`}
      />
      {onToggleMaximize && <ExpandButton maximized={maximized} onToggle={onToggleMaximize} />}
      <figcaption
        className={`absolute bottom-3 left-3 flex items-center gap-3 rounded-full bg-black/60 px-3 py-1 text-sm backdrop-blur transition-opacity duration-300 focus-within:opacity-100 ${showControls ? 'opacity-100' : 'opacity-0'}`}
      >
        {participant.name}&apos;s screen
        <button type="button" onClick={onUnwatch} className="font-semibold text-accent">
          Stop watching
        </button>
      </figcaption>
    </figure>
  );
}
