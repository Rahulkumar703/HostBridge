export interface Selection {
  start: number;
  end: number;
}

/** Insert `insert` at the cursor (replacing a selection). Returns the new text and cursor. */
export function insertAtCursor(
  text: string,
  selection: Selection,
  insert: string,
  maxLength = Infinity,
): { text: string; selection: Selection } {
  const start = Math.max(0, Math.min(selection.start, text.length));
  const end = Math.max(start, Math.min(selection.end, text.length));
  const next = text.slice(0, start) + insert + text.slice(end);
  if (next.length > maxLength) return { text, selection: { start, end } };
  const cursor = start + insert.length;
  return { text: next, selection: { start: cursor, end: cursor } };
}

/** Most recent first, no duplicates, at most `max`. */
export function pushRecent(recent: readonly string[], emoji: string, max = 16): string[] {
  return [emoji, ...recent.filter((e) => e !== emoji)].slice(0, max);
}
