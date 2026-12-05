/** Most recognizer streams running at once (CPU and memory budget). */
export const MAX_STREAMS = 3;

export interface SourceCandidate {
  sourceId: string;
  kind: 'share' | 'mic';
  /** Lower is louder (position in LiveKit's active speakers list); not speaking = Infinity. */
  rank: number;
}

/** Shared screen sound first, then microphones from the loudest speaker down. */
export function prioritize(
  candidates: readonly SourceCandidate[],
  options: { shareSound: boolean; voices: boolean },
): string[] {
  const allowed = candidates.filter((c) =>
    c.kind === 'share' ? options.shareSound : options.voices,
  );
  const order = (kind: 'share' | 'mic') =>
    allowed
      .filter((c) => c.kind === kind)
      .sort((a, b) => a.rank - b.rank || a.sourceId.localeCompare(b.sourceId))
      .map((c) => c.sourceId);
  return [...order('share'), ...order('mic')];
}

/**
 * Picks the streams to run. `wanted` is in priority order. A running stream that is still wanted
 * stays; a stream that is no longer allowed or gone is dropped. A better source takes the place of
 * a running one only when that one is idle (its last segment is final), so no words are cut off.
 */
export function selectStreams(
  current: readonly string[],
  wanted: readonly string[],
  isIdle: (sourceId: string) => boolean,
  max: number = MAX_STREAMS,
): string[] {
  const available = new Set(wanted);
  const next = current.filter((id) => available.has(id));
  const top = wanted.slice(0, max);
  for (const id of top) {
    if (next.includes(id)) continue;
    if (next.length < max) {
      next.push(id);
      continue;
    }
    const replaceable = next.findIndex((running) => !top.includes(running) && isIdle(running));
    if (replaceable >= 0) next[replaceable] = id;
  }
  return next;
}
