import {
  CALL_RING_SECONDS,
  callCardState,
  type AnyConversation,
  type DmCallMedia,
  type LocalMessage,
} from '@hostbridge/shared';

/** A call from the other person that still rings and has not been answered or dismissed. */
export interface IncomingCall {
  messageId: string;
  conversationId: string;
  roomCode: string;
  media: DmCallMedia;
  callerName: string;
  /** Epoch milliseconds when the ring ends (the invitation turns into a missed call). */
  endsAt: number;
}

/**
 * The newest ringing call invitation from the other person in a direct chat, or null.
 * Skips my own invitations, answered or ended calls, ones past CALL_RING_SECONDS, and message ids in
 * `dismissed` (declined, accepted or already announced).
 */
export function pickIncomingCall(input: {
  conversations: readonly AnyConversation[];
  messages: Readonly<Record<string, readonly LocalMessage[]>>;
  myId: string;
  nowMs: number;
  dismissed: ReadonlySet<string>;
}): IncomingCall | null {
  let best: IncomingCall | null = null;
  let bestAt = -Infinity;
  for (const conversation of input.conversations) {
    if (conversation.kind === 'room') continue;
    for (const m of input.messages[conversation.id] ?? []) {
      if (m.kind !== 'call_invite' || !m.roomCode || !m.callMedia) continue;
      if (m.senderId === input.myId || m.status === 'sending' || m.status === 'failed') continue;
      if (input.dismissed.has(m.id)) continue;
      if (callCardState(m, input.nowMs) !== 'ringing') continue;
      const at = Date.parse(m.createdAt);
      if (at <= bestAt) continue;
      bestAt = at;
      best = {
        messageId: m.id,
        conversationId: conversation.id,
        roomCode: m.roomCode,
        media: m.callMedia,
        callerName: conversation.peer.displayName,
        endsAt: at + CALL_RING_SECONDS * 1000,
      };
    }
  }
  return best;
}
