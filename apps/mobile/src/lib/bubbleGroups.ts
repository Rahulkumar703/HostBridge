export interface GroupInput {
  id: string;
  senderId: string;
  createdAt: string;
}

export interface GroupPlace {
  /** Newest bubble of its group (shown at the bottom): gets the tail corner and the avatar. */
  last: boolean;
  /** Oldest bubble of its group (shown at the top): gets the normal gap above. */
  first: boolean;
}

const dayKey = (iso: string) => new Date(iso).toDateString();

const together = (a: GroupInput, b: GroupInput) =>
  a.senderId === b.senderId && dayKey(a.createdAt) === dayKey(b.createdAt);

/**
 * Where each message sits in its run of consecutive messages from the same sender on the same day.
 * `messages` is newest first (the order the inverted list uses).
 */
export function groupPlaces(messages: readonly GroupInput[]): Map<string, GroupPlace> {
  const places = new Map<string, GroupPlace>();
  messages.forEach((m, i) => {
    const newer = messages[i - 1];
    const older = messages[i + 1];
    places.set(m.id, {
      last: !newer || !together(newer, m),
      first: !older || !together(older, m),
    });
  });
  return places;
}
