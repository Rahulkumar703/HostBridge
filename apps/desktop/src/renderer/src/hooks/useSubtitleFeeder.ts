import { useEffect, useRef } from 'react';
import type { ParticipantView } from '../realtime/types';
import { AudioFeeder } from '../subtitles/audioFeeder';
import { prioritize, selectStreams, type SourceCandidate } from '../subtitles/streamSelection';

/** The real browser track behind a LiveKit track (the call tracks expose it). */
export function rawTrack(track: unknown): MediaStreamTrack | null {
  const candidate = (track as { mediaStreamTrack?: unknown } | null)?.mediaStreamTrack;
  return typeof MediaStreamTrack !== 'undefined' && candidate instanceof MediaStreamTrack
    ? candidate
    : null;
}

export interface FeederInput {
  participants: readonly ParticipantView[];
  shareSound: boolean;
  voices: boolean;
  /** Changes when a segment finishes, so a waiting switch can happen then. */
  lines: readonly unknown[];
}

/** Candidate sources and their tracks, from the remote participants only. */
export function collectSources(participants: readonly ParticipantView[]): {
  candidates: SourceCandidate[];
  tracks: Map<string, MediaStreamTrack>;
} {
  const candidates: SourceCandidate[] = [];
  const tracks = new Map<string, MediaStreamTrack>();
  for (const participant of participants) {
    if (participant.isLocal) continue;
    const rank = participant.speakingRank ?? Number.POSITIVE_INFINITY;
    const share = rawTrack(participant.shareAudioTrack);
    if (share) {
      const sourceId = `share:${participant.id}`;
      candidates.push({ sourceId, kind: 'share', rank });
      tracks.set(sourceId, share);
    }
    const mic = rawTrack(participant.audioTrack);
    if (mic) {
      const sourceId = `mic:${participant.id}`;
      candidates.push({ sourceId, kind: 'mic', rank });
      tracks.set(sourceId, mic);
    }
  }
  return { candidates, tracks };
}

/**
 * Feeds the chosen remote audio to the engine while subtitles are on (status 'on'). At most three
 * streams, shared screen sound first; a stream is replaced only once its last line is final.
 */
export function useSubtitleFeeder(
  active: boolean,
  input: FeederInput,
  isIdle: (sourceId: string) => boolean,
  pushPcm: (sourceId: string, pcm: Int16Array) => void,
): void {
  const feederRef = useRef<AudioFeeder | null>(null);
  const currentRef = useRef<string[]>([]);
  const pushRef = useRef(pushPcm);
  pushRef.current = pushPcm;

  useEffect(() => {
    if (!active) {
      currentRef.current = [];
      feederRef.current?.close();
      return;
    }
    feederRef.current ??= new AudioFeeder((id, pcm) => pushRef.current(id, pcm));
    const { candidates, tracks } = collectSources(input.participants);
    const wanted = prioritize(candidates, input);
    currentRef.current = selectStreams(currentRef.current, wanted, isIdle);
    const chosen = new Map<string, MediaStreamTrack>();
    for (const id of currentRef.current) {
      const track = tracks.get(id);
      if (track) chosen.set(id, track);
    }
    void feederRef.current.sync(chosen);
  }, [active, input, isIdle]);

  useEffect(() => () => feederRef.current?.close(), []);
}
