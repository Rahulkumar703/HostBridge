import { memo, useEffect, useRef, useState } from 'react';
import { useOnScreen, useTrackAttach } from '../hooks/useTrackAttach';
import type { ParticipantView } from '../realtime/types';
import { CaptionsIcon, ExpandIcon, PinIcon, ScreenIcon } from './Icons';

/** The owner's Remove button on a tile, with a confirmation before anything happens. */
function RemoveControl({ name, onRemove }: { name: string; onRemove(): void }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        aria-label={`Remove ${name}`}
        title="Remove from the room"
        className="absolute right-2 bottom-2 z-10 rounded-full bg-scrim/70 px-2.5 py-1 text-xs font-semibold text-danger opacity-0 backdrop-blur transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      >
        Remove
      </button>
    );
  }
  return (
    <div
      role="alertdialog"
      aria-label={`Remove ${name}?`}
      className="absolute inset-0 z-20 grid place-content-center justify-items-center gap-2 bg-scrim/85 p-2 text-center"
    >
      <p className="text-xs">Remove {name} from the room?</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            setConfirming(false);
            onRemove();
          }}
          aria-label={`Yes, remove ${name}`}
          className="btn btn-danger px-3 py-1 text-xs"
        >
          Yes, remove
        </button>
        <button
          type="button"
          autoFocus
          onClick={() => setConfirming(false)}
          className="btn btn-secondary px-3 py-1 text-xs"
        >
          Keep
        </button>
      </div>
    </div>
  );
}

/** Fills the window below the title bar with no border, radius or chrome while maximized. */
const MAXIMIZED = 'fixed inset-x-0 top-9 bottom-0 z-30 !rounded-none !border-0 bg-video';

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
      className={`absolute top-2 right-12 z-10 grid h-9 w-9 place-items-center rounded-full backdrop-blur transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 ${pinned ? 'bg-accent text-accent-ink opacity-100' : 'bg-scrim/60 text-fg opacity-0'}`}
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
      className="absolute top-2 right-2 z-10 grid h-9 w-9 place-items-center rounded-full bg-scrim/60 text-fg opacity-0 backdrop-blur transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
    >
      <ExpandIcon shrink={maximized} />
    </button>
  );
}

interface VideoTileProps {
  participant: ParticipantView;
  /** Shows a Pin button (hover) that puts this person on the big tile. */
  canPin?: boolean;
  pinned?: boolean;
  /** Pin this person, or `null` to unpin. Must be stable (see CallView). */
  onPin?: (participantId: string | null) => void;
  /** The name label is not shown while the view is locked. */
  hideLabel?: boolean;
  maximized?: boolean;
  onToggleMaximize?: (participantId: string) => void;
  /** Small square tile for the strip under a pinned screen share. */
  compact?: boolean;
  /** Set when this person is sharing: clicking the tile pins (or unpins) their screen. */
  canShare?: boolean;
  onToggleShare?: (participant: ParticipantView) => void;
  /** Owner only: shows a Remove button (hover and focus) that asks first. Must be stable. */
  onRemove?: (participantId: string) => void;
  /** This person has subtitles on: a small captions icon next to the name. */
  subtitlesOn?: boolean;
}

/** Only what a tile draws decides a re-render; a new participant object with the same content does not. */
function sameProps(a: VideoTileProps, b: VideoTileProps): boolean {
  const x = a.participant;
  const y = b.participant;
  return (
    x.id === y.id &&
    x.name === y.name &&
    x.isLocal === y.isLocal &&
    x.videoTrack === y.videoTrack &&
    x.shareAvailable === y.shareAvailable &&
    x.shareTrack === y.shareTrack &&
    x.connectionLost === y.connectionLost &&
    a.canPin === b.canPin &&
    a.pinned === b.pinned &&
    a.onPin === b.onPin &&
    a.hideLabel === b.hideLabel &&
    a.maximized === b.maximized &&
    a.onToggleMaximize === b.onToggleMaximize &&
    a.compact === b.compact &&
    a.canShare === b.canShare &&
    a.onToggleShare === b.onToggleShare &&
    a.onRemove === b.onRemove &&
    a.subtitlesOn === b.subtitlesOn
  );
}

function VideoTileView({
  participant,
  compact = false,
  maximized = false,
  onToggleMaximize,
  canShare = false,
  onToggleShare,
  hideLabel = false,
  canPin = false,
  pinned = false,
  onPin,
  onRemove,
  subtitlesOn = false,
}: VideoTileProps) {
  const figureRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const track = participant.videoTrack;
  const visible = useOnScreen(figureRef);
  useTrackAttach(track, videoRef, visible);
  const watching = participant.shareTrack !== null;

  // Your own tile starts with "Your video", which no label of someone else can start with, so a
  // participant cannot pass as you to a screen reader by putting "(you)" in their name.
  const label = participant.isLocal
    ? `Your video, ${participant.name}`
    : `Video of ${participant.name}`;

  return (
    <figure
      ref={figureRef}
      aria-label={label}
      className={`group card overflow-hidden rounded-tile ${maximized ? MAXIMIZED : `relative ${compact ? 'aspect-video w-full shrink-0' : 'h-full min-h-0 w-full'}`}`}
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
      {participant.connectionLost && (
        <div
          role="status"
          className="absolute inset-0 z-[8] grid place-items-center bg-scrim/50 backdrop-blur-md"
        >
          <span className="pill border-warn text-warn">Reconnecting…</span>
        </div>
      )}
      {canShare && onToggleShare && !maximized && (
        <>
          <button
            type="button"
            onClick={() => onToggleShare(participant)}
            aria-pressed={watching}
            aria-label={
              watching ? `Hide ${participant.name}'s screen` : `Watch ${participant.name}'s screen`
            }
            title={watching ? 'Hide this screen' : 'Show this screen'}
            className="absolute inset-0 z-[5] cursor-pointer rounded-tile"
          />
          <span
            aria-hidden
            className={`pointer-events-none absolute top-2 left-2 z-[6] flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ${watching ? 'bg-accent text-accent-ink' : 'bg-scrim/70 text-accent'}`}
          >
            <ScreenIcon />
            {compact ? '' : watching ? 'Showing' : 'Sharing'}
          </span>
        </>
      )}
      {canPin && onPin && (
        <PinButton
          name={participant.name}
          pinned={pinned}
          onToggle={() => onPin(pinned ? null : participant.id)}
        />
      )}
      {onRemove && !participant.isLocal && !maximized && (
        <RemoveControl name={participant.name} onRemove={() => onRemove(participant.id)} />
      )}
      {onToggleMaximize && (
        <ExpandButton maximized={maximized} onToggle={() => onToggleMaximize(participant.id)} />
      )}
      {!hideLabel && (
        <figcaption
          className={`absolute rounded-full bg-scrim/60 font-medium backdrop-blur ${compact ? 'bottom-2 left-2 max-w-[calc(100%-1rem)] truncate px-2 py-0.5 text-xs' : 'bottom-3 left-3 px-3 py-1 text-sm'}`}
        >
          {participant.name}
          {/* "(you)" is its own styled element, so another person cannot fake it with their name. */}
          {participant.isLocal && <span className="ml-1 text-muted">(you)</span>}
          {subtitlesOn && !participant.isLocal && (
            <span
              role="img"
              aria-label={`${participant.name} has subtitles on`}
              title={`${participant.name} has subtitles on`}
              className="ml-1.5 inline-block align-middle text-accent [&_svg]:h-4 [&_svg]:w-4"
            >
              <CaptionsIcon />
            </span>
          )}
        </figcaption>
      )}
    </figure>
  );
}

export const VideoTile = memo(VideoTileView, sameProps);

/** Plays a remote participant's audio. Renders nothing visible. */
export function RemoteAudio({
  participant,
  muted = false,
}: {
  participant: ParticipantView;
  /**
   * Silences playback here only. The track stays attached and the element keeps playing, because
   * the subtitle feeder reads the same remote track and needs it flowing.
   */
  muted?: boolean;
}) {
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

  return track ? (
    <audio ref={audioRef} autoPlay muted={muted} data-testid={`audio-${participant.id}`} />
  ) : null;
}

/** A watched screen share. Only rendered while the viewer chose Watch, so nothing is decoded otherwise. */
function ShareTileView({
  participant,
  onUnwatch,
  maximized = false,
  showControls = true,
  onToggleMaximize,
  muted = false,
}: {
  participant: ParticipantView;
  /** Silences the share's computer sound here (the track stays attached for subtitles). */
  muted?: boolean;
  onUnwatch(participantId: string): void;
  /** The text button fades with the control bar (false while idle). */
  showControls?: boolean;
  maximized?: boolean;
  onToggleMaximize?: (participantId: string) => void;
}) {
  const figureRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const soundRef = useRef<HTMLAudioElement>(null);
  const track = participant.shareTrack;
  const soundTrack = participant.shareAudioTrack;

  const visible = useOnScreen(figureRef);
  useTrackAttach(track, videoRef, visible);

  // The computer sound of the share plays only while the share is watched.
  useTrackAttach(soundTrack, soundRef, true);

  return (
    <figure
      ref={figureRef}
      aria-label={`Screen share of ${participant.name}`}
      className={`group card overflow-hidden rounded-tile ${maximized ? MAXIMIZED : 'relative h-full min-h-0 w-full'}`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`h-full w-full ${maximized ? 'object-cover' : 'object-contain'}`}
      />
      {soundTrack && (
        <audio
          ref={soundRef}
          autoPlay
          muted={muted}
          data-testid={`share-audio-${participant.id}`}
        />
      )}
      {onToggleMaximize && (
        <ExpandButton maximized={maximized} onToggle={() => onToggleMaximize(participant.id)} />
      )}
      <figcaption
        className={`absolute bottom-3 left-3 flex items-center gap-3 rounded-full bg-scrim/60 px-3 py-1 text-sm backdrop-blur transition-opacity duration-300 focus-within:opacity-100 ${showControls ? 'opacity-100' : 'opacity-0'}`}
      >
        {participant.name}&apos;s screen
        <button
          type="button"
          onClick={() => onUnwatch(participant.id)}
          className="font-semibold text-accent"
        >
          Stop watching
        </button>
      </figcaption>
    </figure>
  );
}

export const ShareTile = memo(ShareTileView);
