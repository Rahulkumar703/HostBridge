import {
  decodeChatPacket,
  mergeLiveAndStored,
  type DmMessage,
  type SubtitleCard,
} from '@hostbridge/shared';

export interface ChatItem {
  id: string;
  /** LiveKit identity of the sender ("" for system lines). */
  identity: string;
  name: string;
  text: string;
  at: number;
  mine: boolean;
  kind: 'message' | 'system' | 'subtitle';
  /** Matches the stored copy of the message (v2 packets); null for v1 and system lines. */
  clientId: string | null;
  /** The card of kind "subtitle" (ADR-0030). */
  subtitle?: SubtitleCard | null;
}

export const MAX_ITEMS = 200;
const WINDOW_MS = 5000;
const MAX_PER_WINDOW = 5;

/**
 * Receive rules of ADR-0015: the sender is what LiveKit reports (never a field in the packet), the
 * packet is validated (v1 or v2), at most 5 messages per sender per 5 seconds, at most 200 items.
 */
export class ChatInbox {
  private recent = new Map<string, number[]>();
  private counter = 0;

  accept(
    payload: Uint8Array,
    sender: { identity: string; name: string } | undefined,
    now: number,
  ): ChatItem | null {
    if (!sender?.identity) return null;
    const packet = decodeChatPacket(payload);
    if (packet === null) return null;
    const times = (this.recent.get(sender.identity) ?? []).filter((t) => now - t < WINDOW_MS);
    if (times.length >= MAX_PER_WINDOW) return null;
    times.push(now);
    this.recent.set(sender.identity, times);
    return this.item(
      sender.identity,
      sender.name || 'Guest',
      packet.text,
      now,
      false,
      'message',
      packet.cid,
    );
  }

  item(
    identity: string,
    name: string,
    text: string,
    at: number,
    mine: boolean,
    kind: ChatItem['kind'],
    clientId: string | null = null,
  ): ChatItem {
    this.counter += 1;
    return { id: `${at}-${this.counter}`, identity, name, text, at, mine, kind, clientId };
  }
}

export function appendCapped(list: ChatItem[], item: ChatItem): ChatItem[] {
  const next = [...list, item];
  return next.length > MAX_ITEMS ? next.slice(next.length - MAX_ITEMS) : next;
}

/** A stored text message as an in-call chat item. */
export function storedToItem(
  m: DmMessage,
  myId: string,
  nameOf: (senderId: string) => string,
): ChatItem {
  return {
    id: `stored-${m.id}`,
    identity: m.senderId,
    name: nameOf(m.senderId),
    text: m.text ?? '',
    at: Date.parse(m.createdAt),
    mine: m.senderId === myId,
    kind: m.kind === 'subtitle' && m.subtitle ? 'subtitle' : 'message',
    clientId: m.clientId,
    subtitle: m.kind === 'subtitle' ? (m.subtitle ?? null) : null,
  };
}

/** Live and stored copies of one message show once (stored wins); everything stays in time order. */
export function mergeCallChat(live: readonly ChatItem[], stored: readonly ChatItem[]): ChatItem[] {
  const storedWithId = stored.filter(
    (s): s is ChatItem & { clientId: string } => s.clientId !== null,
  );
  return mergeLiveAndStored(live, storedWithId).sort((a, b) => a.at - b.at);
}
