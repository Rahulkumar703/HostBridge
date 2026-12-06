import type { SubtitleStatus, SubtitleText, SubtitlesApi } from '@hostbridge/shared';

export type { SubtitleStatus };
export type SubtitleTextEvent = SubtitleText;
/** The engine bridge the renderer uses (shared type). Tests pass a fake. */
export type SubtitlesAdapter = SubtitlesApi;

export interface SubtitleLine {
  /** Local id, stable while the line is edited by partial results. */
  id: number;
  sourceId: string;
  text: string;
  final: boolean;
  /** Palette index 0 to 7, set once when the line is created and never changed. */
  color: number;
  /** Sequence number of the latest event; a correction (`replaces`) matches it. */
  seq?: number;
}

/**
 * `share:<participantId>` is a shared screen's sound, `mic:<participantId>` a microphone.
 * `ai:<name>` is reserved for an answer written by a model (planned: questions asked in the call
 * are answered in the same list); nothing produces such lines yet.
 */
export function sourceKind(sourceId: string): 'share' | 'mic' | 'ai' {
  if (sourceId.startsWith('share:')) return 'share';
  return sourceId.startsWith('ai:') ? 'ai' : 'mic';
}

export function sourceParticipantId(sourceId: string): string {
  return sourceId.slice(sourceId.indexOf(':') + 1);
}
