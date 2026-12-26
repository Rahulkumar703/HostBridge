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

/** `share:<participantId>` is a shared screen's sound, `mic:<participantId>` a microphone. */
export function sourceKind(sourceId: string): 'share' | 'mic' {
  return sourceId.startsWith('share:') ? 'share' : 'mic';
}

export function sourceParticipantId(sourceId: string): string {
  return sourceId.slice(sourceId.indexOf(':') + 1);
}
