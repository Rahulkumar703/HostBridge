import { useEffect, useRef } from 'react';
import type { ParticipantView } from '../realtime/types';

export function VideoTile({ participant }: { participant: ParticipantView }) {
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

  const label = participant.isLocal ? `${participant.name} (you)` : participant.name;

  return (
    <figure
      aria-label={`Video of ${label}`}
      className="card relative aspect-video overflow-hidden rounded-[1.25rem]"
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
          <span className="grid h-24 w-24 place-items-center rounded-full bg-accent text-4xl font-semibold text-accent-ink shadow-glow">
            {participant.name.slice(0, 1).toUpperCase()}
          </span>
        </div>
      )}
      <figcaption className="absolute bottom-3 left-3 rounded-full bg-black/60 px-3 py-1 text-sm font-medium backdrop-blur">
        {participant.name}
        {/* "(you)" is its own styled element, so another person cannot fake it with their name. */}
        {participant.isLocal && <span className="ml-1 text-muted">(you)</span>}
      </figcaption>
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
}: {
  participant: ParticipantView;
  onUnwatch(): void;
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
      className="card relative aspect-video overflow-hidden rounded-[1.25rem]"
    >
      <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-contain" />
      <figcaption className="absolute bottom-3 left-3 flex items-center gap-3 rounded-full bg-black/60 px-3 py-1 text-sm backdrop-blur">
        {participant.name}&apos;s screen
        <button type="button" onClick={onUnwatch} className="font-semibold text-accent">
          Stop watching
        </button>
      </figcaption>
    </figure>
  );
}
