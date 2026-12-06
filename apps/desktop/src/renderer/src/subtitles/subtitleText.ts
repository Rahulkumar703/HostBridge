import type { SubtitleLine, SubtitleTextEvent } from './types';

/** Only the last lines are kept in memory (for scrolling back); cleared on leave, never stored. */
export const MAX_LINES = 100;
const MAX_TEXT = 400;
export const PALETTE_SIZE = 8;

/** Stable colour for a new line: cycles by id, and never equals the previous line's colour. */
export function pickColor(id: number, previous: number | undefined): number {
  const wanted = id % PALETTE_SIZE;
  return wanted === previous ? (wanted + 1) % PALETTE_SIZE : wanted;
}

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
  if (event.replaces) {
    // A correction: swap the text of the finished line in place (same id, so no flicker).
    const text = event.text.trim().slice(0, MAX_TEXT);
    const at = state.lines.findLastIndex(
      (line) => line.final && line.sourceId === event.sourceId && line.seq === event.seq,
    );
    if (at < 0 || text === '') return state;
    const lines = [...state.lines];
    lines[at] = { ...(lines[at] as SubtitleLine), text };
    return { ...state, lines };
  }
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
    else lines[openIndex] = { ...open, text, final: event.final, seq: event.seq };
  } else if (text !== '') {
    const color = pickColor(nextId, lines[lines.length - 1]?.color);
    lines.push({
      id: nextId,
      sourceId: event.sourceId,
      text,
      final: event.final,
      seq: event.seq,
      color,
    });
    nextId += 1;
  }
  if (lines.length > MAX_LINES) lines = lines.slice(lines.length - MAX_LINES);
  return { lines, nextId, lastSeq };
}

/** True when the source has no unfinished line: a safe moment to switch it off or replace it. */
export function isSourceIdle(lines: readonly SubtitleLine[], sourceId: string): boolean {
  return !lines.some((line) => line.sourceId === sourceId && !line.final);
}

/** The clipboard limit of the main process (COPY_SUBTITLE_TEXT_MAX in packages/shared). */
const COPY_LIMIT = 4000;

/**
 * Plain text for the clipboard, one line per sentence. The speaker's name is written only when the
 * speaker changes. Over the limit, the oldest lines are dropped (the newest text is kept whole).
 */
export function linesToText(
  lines: readonly SubtitleLine[],
  nameOf: (sourceId: string) => string,
  limit: number = COPY_LIMIT,
): string {
  const render = (from: number) =>
    lines
      .slice(from)
      .map((line, i, all) => {
        const same = i > 0 && all[i - 1]?.sourceId === line.sourceId;
        return same ? line.text : `${nameOf(line.sourceId)}: ${line.text}`;
      })
      .join('\n');
  let from = 0;
  let text = render(0);
  while (text.length > limit && from < lines.length - 1) {
    from += 1;
    text = render(from);
  }
  return text.length > limit ? text.slice(text.length - limit) : text;
}
