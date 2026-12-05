import type { SubtitleLine, SubtitleTextEvent } from './types';

/** Only the last lines are kept (memory and screen space). */
export const MAX_LINES = 6;
const MAX_TEXT = 400;

export interface TextState {
  lines: readonly SubtitleLine[];
  nextId: number;
  /** Highest sequence number seen per source, so a late partial never replaces newer text. */
  lastSeq: Readonly<Record<string, number>>;
}

export const EMPTY_TEXT: TextState = { lines: [], nextId: 1, lastSeq: {} };

/** Folds one engine result into the lines: partials edit the open line, finals close it. */
export function applyText(state: TextState, event: SubtitleTextEvent): TextState {
  if (typeof event.sourceId !== 'string' || typeof event.text !== 'string') return state;
  const seen = state.lastSeq[event.sourceId];
  if (seen !== undefined && event.seq < seen) return state;
  const lastSeq = { ...state.lastSeq, [event.sourceId]: event.seq };
  const text = event.text.trim().slice(0, MAX_TEXT);
  const openIndex = state.lines.findLastIndex(
    (line) => line.sourceId === event.sourceId && !line.final,
  );

  let lines = [...state.lines];
  let nextId = state.nextId;
  if (openIndex >= 0) {
    const open = lines[openIndex] as SubtitleLine;
    if (text === '' && event.final) lines.splice(openIndex, 1);
    else lines[openIndex] = { ...open, text, final: event.final };
  } else if (text !== '') {
    lines.push({ id: nextId, sourceId: event.sourceId, text, final: event.final });
    nextId += 1;
  }
  if (lines.length > MAX_LINES) lines = lines.slice(lines.length - MAX_LINES);
  return { lines, nextId, lastSeq };
}

/** True when the source has no unfinished line: a safe moment to switch it off or replace it. */
export function isSourceIdle(lines: readonly SubtitleLine[], sourceId: string): boolean {
  return !lines.some((line) => line.sourceId === sourceId && !line.final);
}

/** Plain text for the clipboard: "Name: words". */
export function lineToText(name: string, line: SubtitleLine): string {
  return `${name}: ${line.text}`;
}

export function linesToText(
  lines: readonly SubtitleLine[],
  nameOf: (sourceId: string) => string,
): string {
  return lines.map((line) => lineToText(nameOf(line.sourceId), line)).join('\n');
}
