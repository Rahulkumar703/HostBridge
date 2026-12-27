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

/** The source id of the computer sound capture. */
export const COMPUTER_SOURCE_ID = 'share:computer';

export interface FeederInput {
  participants: readonly ParticipantView[];
  /** Use what other people say (default true). */
  others?: boolean;
  /** Use the sound of screens they share (default true). */
  othersScreen?: boolean;
  /** Use your own microphone (default false here). */
  myVoice?: boolean;
  /** Use this PC's own sound: your shared sound, or the computer sound capture (default false). */
  mySound?: boolean;
  /** The computer sound capture (not a share), fed as `share:computer`. */
  computerSound?: MediaStreamTrack | null;
  /** Changes when a segment finishes, so a waiting switch can happen then. */
  lines: readonly unknown[];
}

/** Candidate sources and their tracks: the others (default) and/or you, as chosen. */
export function collectSources(
  participants: readonly ParticipantView[],
  scope: { others?: boolean; othersScreen?: boolean; myVoice?: boolean; mySound?: boolean } = {},
  computerSound: MediaStreamTrack | null = null,
): {
  candidates: SourceCandidate[];
  tracks: Map<string, MediaStreamTrack>;
} {
  const { others = true, othersScreen = true, myVoice = false, mySound = false } = scope;
  const candidates: SourceCandidate[] = [];
  const tracks = new Map<string, MediaStreamTrack>();
  for (const participant of participants) {
    const voice = participant.isLocal ? myVoice : others;
    const screen = participant.isLocal ? mySound : othersScreen;
    if (!voice && !screen) continue;
    const rank = participant.speakingRank ?? Number.POSITIVE_INFINITY;
    const share = !screen
      ? null
      : rawTrack(
          participant.isLocal ? participant.ownShareAudioTrack : participant.shareAudioTrack,
        );
    if (share) {
      const sourceId = `share:${participant.id}`;
      candidates.push({ sourceId, kind: 'share', rank });
      tracks.set(sourceId, share);
    }
    const mic = !voice
      ? null
      : rawTrack(participant.isLocal ? participant.ownAudioTrack : participant.audioTrack);
    if (mic) {
      const sourceId = `mic:${participant.id}`;
      candidates.push({ sourceId, kind: 'mic', rank });
      tracks.set(sourceId, mic);
    }
  }
  if (mySound && computerSound) {
    candidates.push({
      sourceId: COMPUTER_SOURCE_ID,
      kind: 'share',
      rank: Number.POSITIVE_INFINITY,
    });
    tracks.set(COMPUTER_SOURCE_ID, computerSound);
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
    const { candidates, tracks } = collectSources(input.participants, input, input.computerSound);
    const wanted = prioritize(candidates);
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
