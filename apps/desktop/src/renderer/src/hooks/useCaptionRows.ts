import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { CaptionInput, CaptionRow } from '@hostbridge/shared';
import {
  sourceKind,
  sourceParticipantId,
  type SubtitleLine,
  type SubtitleStatus,
} from '../subtitles/types';

/** Captions go this long after the last change. */
export const CAPTION_HIDE_MS = 6000;
/** Turns on screen at once, and the most text kept of one (only its end shows anyway). */
const TURNS = 2;
const TURN_CHARS = 300;

export interface CaptionsSource {
  lines: readonly SubtitleLine[];
  status: SubtitleStatus;
  /** Inputs being heard whose words are not there yet. */
  listening?: readonly CaptionInput[];
  nameOf(sourceId: string): string;
}

const NO_LINES: readonly SubtitleLine[] = [];

/** The end of a long text, starting at a whole word. */
function newest(text: string): string {
  if (text.length <= TURN_CHARS) return text;
  const tail = text.slice(-TURN_CHARS);
  return tail.slice(tail.indexOf(' ') + 1);
}

/**
 * Colours of the speakers. One participant keeps one colour for the microphone and a second,
 * fixed one for a shared screen's sound (palette 0 to 3 for voices, 4 to 7 for shared screens).
 * Assigned in order of first appearance, so people in a call get different colours.
 */
function useSpeakerColors(): (sourceId: string) => number {
  const known = useRef(new Map<string, number>());
  return useCallback((sourceId: string) => {
    const person = sourceParticipantId(sourceId);
    let index = known.current.get(person);
    if (index === undefined) {
      index = known.current.size % 4;
      known.current.set(person, index);
    }
    return sourceKind(sourceId) === 'share' ? index + 4 : index;
  }, []);
}

/** One short plain sentence for each state that is not "on". An error gets its own row instead. */
function describeSubtitleStatus(status: SubtitleStatus): string | null {
  switch (status.state) {
    case 'downloading':
      return `Downloading speech model… ${Math.round(Math.min(100, Math.max(0, status.percent)))}%`;
    case 'loading':
      return 'Getting captions ready…';
    case 'on':
      return status.message?.trim() || null;
    default:
      return null;
  }
}

/**
 * What the captions show now: the last speaker turns, newest at the bottom, and a short engine
 * state. `announce` is what screen readers hear: getting ready, then the newest finished line.
 */
export function useCaptionRows(source: CaptionsSource | undefined): {
  rows: CaptionRow[];
  announce: string;
} {
  const colorOf = useSpeakerColors();
  const lines = source?.lines ?? NO_LINES;
  const state = source?.status.state;
  const note = source ? describeSubtitleStatus(source.status) : null;
  /** Getting ready stays up as long as it lasts; other notes go like lines do. */
  const working = state === 'loading' || state === 'downloading';
  // A line that changes is a new object, so it shows again after it was put away.
  const [gone, setGone] = useState<{ lines: ReadonlySet<SubtitleLine>; note: string | null }>({
    lines: new Set(),
    note: null,
  });
  const fresh = lines.filter((line) => line.text.trim() !== '' && !gone.lines.has(line));
  const showNote = note !== null && (working || note !== gone.note);
  const expiring = fresh.length > 0 || (showNote && !working);

  // One timer, only while something that goes away is showing.
  useEffect(() => {
    if (!expiring) return;
    const timer = setTimeout(() => setGone({ lines: new Set(lines), note }), CAPTION_HIDE_MS);
    return () => clearTimeout(timer);
  }, [expiring, lines, note]);

  if (!source) return { rows: [], announce: '' };

  // Colours are given in order of first appearance.
  for (const line of lines) colorOf(line.sourceId);
  const several = new Set(lines.map((line) => sourceParticipantId(line.sourceId))).size > 1;

  const turns: SubtitleLine[][] = [];
  for (let i = fresh.length - 1; i >= 0; i--) {
    const line = fresh[i] as SubtitleLine;
    const turn = turns[0];
    if (turn && turn[0]?.sourceId === line.sourceId) turn.unshift(line);
    else if (turns.length < TURNS) turns.unshift([line]);
    else break;
  }
  const rows: CaptionRow[] = turns.map((turn) => {
    const last = turn[turn.length - 1] as SubtitleLine;
    return {
      name: several ? source.nameOf(last.sourceId).slice(0, 100) : '',
      tone: colorOf(last.sourceId),
      text: newest(turn.map((line) => line.text.trim()).join(' ')),
    };
  });
  if (showNote) rows.push({ name: '', tone: 0, text: note.slice(0, 1000) });
  else if (source.listening?.length)
    rows.push({ name: '', tone: 0, text: '', listening: [...source.listening] });

  const done = lines.findLast((line) => line.final && line.text.trim() !== '');
  const spoken = done ? `${several ? `${source.nameOf(done.sourceId)}: ` : ''}${done.text}` : '';
  // Said once: the changing download percentage would be read again and again.
  const announce =
    state === 'downloading'
      ? 'Downloading speech model'
      : state === 'loading'
        ? (note ?? '')
        : spoken;
  return { rows, announce };
}

const smallWindow = () => window.innerWidth <= 760 || window.innerHeight <= 560;
function onResize(listener: () => void): () => void {
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
}

/** The captions use their smaller text in a small window. */
export function useCompactWindow(): boolean {
  return useSyncExternalStore(onResize, smallWindow);
}
