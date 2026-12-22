import type { AnyConversation, CallOutcome, DmMessage, RoomConversation } from './messaging';

export type InCallChatTarget = 'origin-direct' | 'room-chat' | 'live-only';

/**
 * Where an in-call message of an account user is stored (ADR-0028).
 *
 * | sender                    | origin 1:1 | third account joined | result         |
 * | guest                     | any        | any                  | live-only      |
 * | origin member             | yes        | no                   | origin-direct  |
 * | origin member or other    | yes        | yes                  | room-chat      |
 * | account user              | none       | any                  | room-chat      |
 * | account user, not a member| yes        | any                  | room-chat      |
 *
 * Guests must pass `senderIsGuest: true`. Once a room chat exists (`hasRoomChat`) an origin
 * member's messages also go there. The room chat is created lazily when the result is 'room-chat'.
 */
export function inCallChatTarget(input: {
  originConversationId: string | null;
  senderIsOriginMember: boolean;
  accountParticipantCount: number;
  thirdJoined: boolean;
  hasRoomChat: boolean;
  senderIsGuest?: boolean;
}): InCallChatTarget {
  if (input.senderIsGuest) return 'live-only';
  if (input.originConversationId === null) return 'room-chat';
  if (input.hasRoomChat || input.thirdJoined) return 'room-chat';
  return input.senderIsOriginMember ? 'origin-direct' : 'room-chat';
}

export interface LiveMessage {
  clientId: string;
}

/** Stored messages win over live ones with the same client id; live-only ones are kept. */
export function mergeLiveAndStored<
  L extends { clientId: string | null },
  S extends { clientId: string },
>(live: readonly L[], stored: readonly S[]): Array<L | S> {
  const seen = new Set(stored.map((m) => m.clientId));
  return [...stored, ...live.filter((m) => m.clientId === null || !seen.has(m.clientId))];
}

export function applyCallUpdates(
  messages: readonly DmMessage[],
  updates: readonly { messageId: string; call: CallOutcome }[],
): DmMessage[] {
  if (updates.length === 0) return [...messages];
  const map = new Map(updates.map((u) => [u.messageId, u.call]));
  return messages.map((m) => {
    const call = map.get(m.id);
    return call ? { ...m, call } : m;
  });
}

export function dropClosedRooms<T extends AnyConversation>(
  conversations: readonly T[],
  openIds: readonly string[],
): T[] {
  const open = new Set(openIds);
  return conversations.filter((c) => c.kind !== 'room' || open.has(c.id));
}

/** 'Room ABCDE-FGHJK · 4 people'. */
export function roomTitle(conv: Pick<RoomConversation, 'code' | 'memberCount'>): string {
  const raw = conv.code.replace(/-/g, '');
  const code = raw.length === 10 ? `${raw.slice(0, 5)}-${raw.slice(5)}` : conv.code;
  const n = conv.memberCount;
  return `Room ${code} \u00b7 ${n} ${n === 1 ? 'person' : 'people'}`;
}

/** Up to two capital letters from a display name. */
export function memberInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = [...(parts[0] ?? '')][0] ?? '';
  const second = parts.length > 1 ? ([...(parts[parts.length - 1] ?? '')][0] ?? '') : '';
  return (first + second).toUpperCase();
}
