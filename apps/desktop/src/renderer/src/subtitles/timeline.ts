/** An answer remembers the newest subtitle line at the time it started (null: there was none). */
export interface PlacedAnswer {
  id: string;
  afterLineId: number | null;
}

export type TimelineItem<L, A> =
  { type: 'line'; key: string; line: L } | { type: 'answer'; key: string; answer: A };

/**
 * One list for the subtitle panel: the lines in order, each answer right after the line it
 * followed (several answers after one line keep their own order). An answer whose line is gone
 * (older lines are dropped first) or that started before any line goes to the top.
 */
export function buildTimeline<L extends { id: number }, A extends PlacedAnswer>(
  lines: readonly L[],
  answers: readonly A[],
): TimelineItem<L, A>[] {
  if (answers.length === 0) {
    return lines.map((line) => ({ type: 'line', key: `l${line.id}`, line }));
  }
  const known = new Set(lines.map((line) => line.id));
  const after = new Map<number, A[]>();
  const first: A[] = [];
  for (const answer of answers) {
    if (answer.afterLineId === null || !known.has(answer.afterLineId)) {
      first.push(answer);
    } else {
      const list = after.get(answer.afterLineId);
      if (list) list.push(answer);
      else after.set(answer.afterLineId, [answer]);
    }
  }
  const item = (answer: A): TimelineItem<L, A> => ({
    type: 'answer',
    key: `a${answer.id}`,
    answer,
  });
  const out: TimelineItem<L, A>[] = first.map(item);
  for (const line of lines) {
    out.push({ type: 'line', key: `l${line.id}`, line });
    for (const answer of after.get(line.id) ?? []) out.push(item(answer));
  }
  return out;
}
