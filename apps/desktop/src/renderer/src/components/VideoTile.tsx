import { memo, useEffect, useRef } from 'react';
import { usePinchZoom } from '../hooks/usePinchZoom';
import { useOnScreen, useTrackAttach } from '../hooks/useTrackAttach';
import type { ParticipantView } from '../realtime/types';
import { CameraIcon, CaptionsIcon, ExpandIcon, MicIcon, PinIcon, ScreenIcon } from './Icons';
import { MAX_PINNED } from './layout';
import { ResetZoomButton } from './ResetZoomButton';
import { StatsChip, TileQualityMenu, useTileQuality } from './tileQuality';

/** Fills the window below the title bar with no border, radius or chrome while maximized. */
/** Room for the call buttons, which show on hover over a tile that fills the window. */
const ABOVE_BAR = 'bottom-20 short:bottom-16';
const MAXIMIZED =
  'fixed inset-x-0 top-(--title-bar) bottom-0 z-30 !rounded-none !border-0 bg-video';

function PinButton({
  name,
  pinned,
  refused,
  onToggle,
}: {
  name: string;
  pinned: boolean;
  /** The main area is full: pinning is refused (the button stays focusable so the reason is read). */
  refused: boolean;
  onToggle(): void;
}) {
  const blocked = refused && !pinned;
  return (
    <button
      type="button"
      onClick={blocked ? undefined : onToggle}
      aria-pressed={pinned}
      aria-disabled={blocked || undefined}
      aria-label={pinned ? `Unpin ${name}` : `Pin ${name}`}
      title={
        pinned
          ? 'Unpin'
          : blocked
            ? `Only ${MAX_PINNED} can be pinned. Unpin one first.`
            : 'Pin to the main area'
      }
      className={`absolute top-2 right-12 z-10 !h-9 !w-9 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 ${pinned ? 'ctl-glass-on opacity-100' : 'ctl-glass opacity-0'} ${blocked ? 'cursor-not-allowed !opacity-40' : ''}`}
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
      className="ctl-glass absolute top-2 right-2 z-10 !h-9 !w-9 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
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
  /** Pin this person, or unpin them when already pinned. Must be stable (see CallView). */
  onPin?: (participantId: string) => void;
  /** The 5th pin is refused: the Pin button of an unpinned tile is disabled with a reason. */
  pinDisabled?: boolean;
  /** Locked view: no hover overlay, no buttons (pin, full window, remove) and no share badge. */
  hideLabel?: boolean;
  maximized?: boolean;
  onToggleMaximize?: (participantId: string) => void;
  /** Small square tile for the strip under a pinned screen share. */
  compact?: boolean;
  /** Set when this person is sharing: clicking the tile pins (or unpins) their screen. */
  canShare?: boolean;
  onToggleShare?: (participant: ParticipantView) => void;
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
    x.audioTrack === y.audioTrack &&
    x.ownAudioTrack === y.ownAudioTrack &&
    x.shareAvailable === y.shareAvailable &&
    x.shareTrack === y.shareTrack &&
    x.connectionLost === y.connectionLost &&
    a.canPin === b.canPin &&
    a.pinned === b.pinned &&
    a.pinDisabled === b.pinDisabled &&
    a.onPin === b.onPin &&
    a.hideLabel === b.hideLabel &&
    a.maximized === b.maximized &&
    a.onToggleMaximize === b.onToggleMaximize &&
    a.compact === b.compact &&
    a.canShare === b.canShare &&
    a.onToggleShare === b.onToggleShare &&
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
  pinDisabled = false,
  onPin,
  subtitlesOn = false,
}: VideoTileProps) {
  const figureRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const track = participant.videoTrack;
  const visible = useOnScreen(figureRef);
  useTrackAttach(track, videoRef, visible);
  const zoom = usePinchZoom(figureRef, !compact && track !== null, track);
  const quality = useTileQuality('camera', participant.id, track, {
    visible,
    compact,
    maximized,
    isLocal: participant.isLocal,
  });
  const watching = participant.shareTrack !== null;
  const micOn = (participant.isLocal ? participant.ownAudioTrack : participant.audioTrack) != null;

  // Your own tile starts with "Your video", which no label of someone else can start with, so a
  // participant cannot pass as you to a screen reader by putting "(you)" in their name.
  const label = participant.isLocal
    ? `Your video, ${participant.name}`
    : `Video of ${participant.name}`;

  return (
    <figure
      ref={figureRef}
      aria-label={label}
      tabIndex={hideLabel ? undefined : 0}
      className={`group @container tile-glass overflow-hidden rounded-tile ${compact ? '' : 'touch-none'} ${maximized ? MAXIMIZED : `relative ${compact ? 'aspect-video w-full shrink-0' : 'h-full min-h-0 w-full'}`}`}
    >
      {track ? (
        <div ref={zoom.layer} className="h-full w-full origin-top-left">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={participant.isLocal}
            className={`h-full w-full bg-video object-contain ${participant.isLocal ? '-scale-x-100' : ''}`}
          />
        </div>
      ) : (
        <div className="flex h-full items-center justify-center" aria-hidden>
          <span
            className={`grid place-items-center gold-glass rounded-full font-semibold text-accent-ink ${compact ? 'h-12 w-12 text-xl' : 'h-24 w-24 text-4xl'}`}
          >
            {participant.name.slice(0, 1).toUpperCase()}
          </span>
        </div>
      )}
      {participant.connectionLost && (
        <div role="status" className="absolute inset-0 z-[8] grid place-items-center bg-scrim/70">
          <span className="pill-glass border-warn text-warn">Reconnecting…</span>
        </div>
      )}
      {canShare && onToggleShare && !maximized && !hideLabel && (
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
            className={`pointer-events-none absolute top-2 left-2 z-[6] flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ${watching ? 'gold-glass text-accent-ink' : 'bg-scrim/70 text-accent'}`}
          >
            <ScreenIcon />
            {compact ? '' : watching ? 'Showing' : 'Sharing'}
          </span>
        </>
      )}
      {zoom.zoomed && !hideLabel && (
        <ResetZoomButton onReset={zoom.reset} percentRef={zoom.percent} />
      )}
      {canPin && onPin && !hideLabel && (
        <PinButton
          name={participant.name}
          pinned={pinned}
          refused={pinDisabled}
          onToggle={() => onPin(participant.id)}
        />
      )}
      {onToggleMaximize && !hideLabel && (
        <ExpandButton maximized={maximized} onToggle={() => onToggleMaximize(participant.id)} />
      )}
      {quality.enabled && track && !hideLabel && !compact && (
        <TileQualityMenu
          name={participant.name}
          own={quality.own}
          choice={quality.choice}
          onSet={quality.set}
          className="top-2 right-[5.5rem]"
        />
      )}
      {!hideLabel && !compact && (
        <StatsChip
          videoRef={videoRef}
          track={track}
          active={visible}
          // On a narrow tile it makes room for the name.
          className={`right-3 ${maximized ? ABOVE_BAR : 'bottom-3'} transition-opacity @max-[20rem]:group-focus-within:opacity-0 @max-[20rem]:group-hover:opacity-0`}
        />
      )}
      {!hideLabel && (
        <figcaption
          className={`pill-glass absolute flex items-center font-medium transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 opacity-0 ${compact ? 'bottom-2 left-2 max-w-[calc(100%-1rem)] !px-2 !py-0.5 text-xs' : `${maximized ? ABOVE_BAR : 'bottom-3'} left-3 max-w-[calc(100%-1.5rem)] @min-[20rem]:max-w-[calc(100%-9rem)] !px-3 !py-1 text-sm`}`}
        >
          <span className="min-w-0 truncate">{participant.name}</span>
          {/* "(you)" is its own styled element, so another person cannot fake it with their name. */}
          {participant.isLocal && <span className="ml-1 shrink-0 text-muted">(you)</span>}
          <span
            role="img"
            aria-label={micOn ? 'Microphone on' : 'Microphone muted'}
            className={`ml-1.5 inline-block shrink-0 align-middle [&_svg]:h-4 [&_svg]:w-4 ${micOn ? 'text-accent' : 'text-muted'}`}
          >
            <MicIcon off={!micOn} />
          </span>
          <span
            role="img"
            aria-label={track ? 'Camera on' : 'Camera off'}
            className={`ml-1 inline-block shrink-0 align-middle [&_svg]:h-4 [&_svg]:w-4 ${track ? 'text-accent' : 'text-muted'}`}
          >
            <CameraIcon off={!track} />
          </span>
          {subtitlesOn && !participant.isLocal && (
            <span
              role="img"
              aria-label={`${participant.name} has captions on`}
              title={`${participant.name} has captions on`}
              className="ml-1.5 inline-block shrink-0 align-middle text-accent [&_svg]:h-4 [&_svg]:w-4"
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

/** A watched share's computer sound while its picture is not shown (browser mode). */
export function ShareAudio({
  participant,
  muted = false,
}: {
  participant: ParticipantView;
  muted?: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const track = participant.shareAudioTrack;
  useTrackAttach(track, audioRef, true);
  return track ? (
    <audio ref={audioRef} autoPlay muted={muted} data-testid={`share-audio-${participant.id}`} />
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
  quiet = false,
}: {
  participant: ParticipantView;
  /** Locked view: no full-window button and no "<name>'s screen / Stop watching" pill. */
  quiet?: boolean;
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
  const zoom = usePinchZoom(figureRef, track !== null, track);
  const quality = useTileQuality('screen', participant.id, track, {
    visible,
    compact: false,
    maximized,
    isLocal: false,
  });

  // The computer sound of the share plays only while the share is watched.
  useTrackAttach(soundTrack, soundRef, true);

  return (
    <figure
      ref={figureRef}
      aria-label={`Screen share of ${participant.name}`}
      className={`group tile-glass touch-none overflow-hidden rounded-tile ${maximized ? MAXIMIZED : 'relative h-full min-h-0 w-full'}`}
    >
      <div ref={zoom.layer} className="h-full w-full origin-top-left">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="h-full w-full bg-video object-contain"
        />
      </div>
      {zoom.zoomed && !quiet && <ResetZoomButton onReset={zoom.reset} percentRef={zoom.percent} />}
      {soundTrack && (
        <audio
          ref={soundRef}
          autoPlay
          muted={muted}
          data-testid={`share-audio-${participant.id}`}
        />
      )}
      {onToggleMaximize && !quiet && (
        <ExpandButton maximized={maximized} onToggle={() => onToggleMaximize(participant.id)} />
      )}
      {quality.enabled && !quiet && (
        <TileQualityMenu
          name={`${participant.name}'s screen`}
          own={quality.own}
          choice={quality.choice}
          onSet={quality.set}
          className="top-2 right-12"
        />
      )}
      {!quiet && (
        <StatsChip
          videoRef={videoRef}
          track={track}
          active={visible}
          className={`right-3 ${maximized ? ABOVE_BAR : 'bottom-3'}`}
        />
      )}
      {!quiet && (
        <figcaption
          className={`pill-glass absolute ${maximized ? ABOVE_BAR : 'bottom-3'} left-3 !gap-3 !px-3 !py-1 text-sm transition-opacity duration-300 focus-within:opacity-100 ${showControls ? 'opacity-100' : 'opacity-0'}`}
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
      )}
    </figure>
  );
}

export const ShareTile = memo(ShareTileView);
