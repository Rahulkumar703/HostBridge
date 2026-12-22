import { plainRoomCode } from '@hostbridge/shared';
import type { DmState } from './dmStore';

/**
 * Room codes of calls made inside a direct conversation (ADR-0021 amendment 2026-12-21): the room of
 * every call invitation in a one-to-one chat. Group-room chats (ADR-0028) never count. Both people
 * of the direct chat may keep subtitle history of such a room, each on their own PC.
 */
export function directCallCodes(state: Pick<DmState, 'conversations' | 'messages'>): string[] {
  const codes = new Set<string>();
  for (const conversation of state.conversations) {
    if (conversation.kind === 'room') continue;
    for (const message of state.messages[conversation.id] ?? []) {
      if (message.kind === 'call_invite' && message.roomCode) {
        codes.add(plainRoomCode(message.roomCode));
      }
    }
  }
  return [...codes];
}
