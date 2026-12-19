import type { AnyConversation, DmPeer } from '@hostbridge/shared';
export { filterAnyConversations as filterConversations } from './conversations';

/** Ids of people who already have a direct conversation (their rows show in the list above). */
export function knownPeerIds(list: readonly AnyConversation[]): Set<string> {
  return new Set(list.flatMap((c) => (c.kind === 'room' ? [] : [c.peer.id])));
}

/** Server results without yourself and without people you already talk to. */
export function newPeople(
  users: readonly DmPeer[],
  known: ReadonlySet<string>,
  myId: string,
): DmPeer[] {
  return users.filter((u) => u.id !== myId && !known.has(u.id));
}
