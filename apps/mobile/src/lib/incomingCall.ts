// Pure logic for the incoming-call ringing screen (no React Native imports; unit tested in node).
import {
  CALL_RING_SECONDS,
  callCardState,
  type AnyConversation,
  type DmMessage,
} from '@hostbridge/shared';

export interface IncomingCall {
  message: DmMessage;
  conversationId: string;
  callerName: string;
  /** Epoch ms when ringing stops (invite time + CALL_RING_SECONDS). */
  endsAt: number;
}

/** Vibration pattern while ringing: wait, buzz, pause (repeated). */
export const RING_VIBRATION = [0, 700, 900] as const;

type Msg = Pick<DmMessage, 'id' | 'kind' | 'senderId' | 'roomCode' | 'createdAt' | 'call'>;

/** True when this message is a live invite from someone else that is still ringing. */
export function isRingingInvite(m: Msg, nowMs: number, myId: string): boolean {
  return (
    m.kind === 'call_invite' &&
    !!m.roomCode &&
    m.senderId !== myId &&
    callCardState(m, nowMs) === 'ringing'
  );
}

/** The newest invite that should ring now, or null. `handledIds` holds answered/declined ids. */
export function pickIncomingCall(
  conversations: readonly AnyConversation[],
  messages: Readonly<Record<string, readonly DmMessage[] | undefined>>,
  nowMs: number,
  myId: string,
  handledIds: ReadonlySet<string>,
): IncomingCall | null {
  let best: IncomingCall | null = null;
  for (const c of conversations) {
    const list = messages[c.id] ?? (c.lastMessage ? [c.lastMessage] : []);
    for (const m of list) {
      if (handledIds.has(m.id) || !isRingingInvite(m, nowMs, myId)) continue;
      const sentAt = Date.parse(m.createdAt);
      if (best && sentAt <= Date.parse(best.message.createdAt)) continue;
      best = {
        message: m,
        conversationId: c.id,
        callerName:
          c.kind === 'room'
            ? (c.members.find((x) => x.id === m.senderId)?.displayName ?? 'Someone')
            : c.peer.displayName,
        endsAt: sentAt + CALL_RING_SECONDS * 1000,
      };
    }
  }
  return best;
}

/** The ringing invite of one conversation (so "call" joins it instead of starting a new call). */
export function ringingInviteIn(
  messages: readonly DmMessage[] | undefined,
  nowMs: number,
  myId: string,
): DmMessage | null {
  let best: DmMessage | null = null;
  for (const m of messages ?? []) {
    if (isRingingInvite(m, nowMs, myId) && (!best || m.createdAt > best.createdAt)) best = m;
  }
  return best;
}
