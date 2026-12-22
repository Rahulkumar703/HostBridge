import {
  dropClosedRooms,
  plainRoomCode,
  type AnyConversation,
  type DirectConversation,
  type RoomConversation,
} from '@hostbridge/shared';

const sortKey = (c: AnyConversation) => c.lastMessageAt ?? c.createdAt;

/** Merge changed conversations (direct or room) into the list; the most recent comes first. */
export function mergeAny(
  existing: readonly AnyConversation[],
  updates: readonly AnyConversation[],
): AnyConversation[] {
  const map = new Map(existing.map((c) => [c.id, c]));
  for (const c of updates) map.set(c.id, c);
  return [...map.values()].sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
}

/** Room chats the server marked closed are removed, and so are ones not in `openIds`. */
export function visibleConversations(
  list: readonly AnyConversation[],
  openIds?: readonly string[],
): AnyConversation[] {
  const open = list.filter((c) => c.kind !== 'room' || !c.closed);
  return openIds ? dropClosedRooms(open, openIds) : open;
}

export const isRoom = (c: AnyConversation): c is RoomConversation => c.kind === 'room';
export const isDirect = (c: AnyConversation): c is DirectConversation => c.kind !== 'room';

export function totalUnreadAny(list: readonly AnyConversation[]): number {
  return list.reduce((sum, c) => sum + c.unread, 0);
}

/** Display name of a conversation's sender in a room chat; direct chats use the peer. */
export function senderName(c: AnyConversation, senderId: string): string {
  if (c.kind !== 'room') return c.peer.displayName;
  return c.members.find((m) => m.id === senderId)?.displayName ?? 'Member';
}

export function sameRoomCode(a: string, b: string): boolean {
  return plainRoomCode(a) === plainRoomCode(b);
}
