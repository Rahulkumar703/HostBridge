import type { Conversation } from '@hostbridge/shared';

/** Conversations whose person or last message contains the query (case-insensitive). */
export function filterConversations(list: readonly Conversation[], query: string): Conversation[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...list];
  return list.filter(
    (c) =>
      c.peer.displayName.toLowerCase().includes(q) ||
      (c.lastMessage?.text ?? '').toLowerCase().includes(q),
  );
}
