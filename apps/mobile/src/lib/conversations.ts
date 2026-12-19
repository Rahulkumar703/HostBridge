import {
  applyCallUpdates,
  memberInitials,
  roomTitle,
  type AnyConversation,
  type CallOutcome,
  type DmMessage,
} from '@hostbridge/shared';
import type { LocalMessage } from './dm';

type CallUpdate = { messageId: string; call: CallOutcome };

const sortKey = (c: AnyConversation) => c.lastMessageAt ?? c.createdAt;

/** Merge changed conversations (direct or room) into the list; the most recent comes first. */
export function mergeAnyConversations(
  existing: readonly AnyConversation[],
  updates: readonly AnyConversation[],
): AnyConversation[] {
  const map = new Map(existing.map((c) => [c.id, c]));
  for (const c of updates) map.set(c.id, c);
  return [...map.values()].sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
}

/** A closed room chat is never listed (ADR-0028). */
export function openConversations(list: readonly AnyConversation[]): AnyConversation[] {
  return list.filter((c) => c.kind !== 'room' || !c.closed);
}

export function totalUnreadAny(list: readonly AnyConversation[]): number {
  return list.reduce((sum, c) => sum + c.unread, 0);
}

/** The line a chat list and a chat header show as its name. */
export function conversationTitle(c: AnyConversation): string {
  return c.kind === 'room' ? roomTitle(c) : c.peer.displayName;
}

/** Who sent a message, as a name: a room member, the other person, or "Someone". */
export function senderName(c: AnyConversation, senderId: string): string {
  if (c.kind === 'room') return c.members.find((m) => m.id === senderId)?.displayName ?? 'Someone';
  return c.peer.id === senderId ? c.peer.displayName : 'Someone';
}

/** Initials of the first members of a room, for the group avatar. */
export function roomAvatarInitials(c: Extract<AnyConversation, { kind: 'room' }>): string[] {
  return c.members.slice(0, 2).map((m) => memberInitials(m.displayName));
}

/** Conversations whose title, member names or last message contain the query. */
export function filterAnyConversations(
  list: readonly AnyConversation[],
  query: string,
): AnyConversation[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...list];
  return list.filter((c) => {
    const names =
      c.kind === 'room'
        ? [roomTitle(c), ...c.members.map((m) => m.displayName)]
        : [c.peer.displayName];
    return (
      names.some((n) => n.toLowerCase().includes(q)) ||
      (c.lastMessage?.text ?? '').toLowerCase().includes(q)
    );
  });
}

/** Put new call outcomes into every loaded message list. */
export function applyCallUpdatesToLists(
  lists: Record<string, LocalMessage[]>,
  updates: readonly CallUpdate[],
): Record<string, LocalMessage[]> {
  if (updates.length === 0) return lists;
  const out: Record<string, LocalMessage[]> = {};
  for (const [id, list] of Object.entries(lists)) {
    out[id] = applyCallUpdates(list, updates) as LocalMessage[];
  }
  return out;
}

/** Same for the "last message" shown in the chat list. */
export function applyCallUpdatesToConversations(
  list: readonly AnyConversation[],
  updates: readonly CallUpdate[],
): AnyConversation[] {
  if (updates.length === 0) return [...list];
  return list.map((c) => {
    const last: DmMessage | null = c.lastMessage;
    if (!last) return c;
    const [patched] = applyCallUpdates([last], updates);
    return patched && patched !== last ? { ...c, lastMessage: patched } : c;
  });
}
