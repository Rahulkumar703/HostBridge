import { decodeChatMessage } from '@hostbridge/shared';

export interface ChatItem {
  id: string;
  /** LiveKit identity of the sender ("" for system lines). */
  identity: string;
  name: string;
  text: string;
  at: number;
  mine: boolean;
  kind: 'message' | 'system';
}

export const MAX_ITEMS = 200;
const WINDOW_MS = 5000;
const MAX_PER_WINDOW = 5;

/**
 * Receive rules of ADR-0015: the sender is what LiveKit reports (never a field in the packet), the
 * packet is validated, at most 5 messages per sender per 5 seconds, at most 200 items kept.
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
    const text = decodeChatMessage(payload);
    if (text === null) return null;
    const times = (this.recent.get(sender.identity) ?? []).filter((t) => now - t < WINDOW_MS);
    if (times.length >= MAX_PER_WINDOW) return null;
    times.push(now);
    this.recent.set(sender.identity, times);
    return this.item(sender.identity, sender.name || 'Guest', text, now, false, 'message');
  }

  item(
    identity: string,
    name: string,
    text: string,
    at: number,
    mine: boolean,
    kind: ChatItem['kind'],
  ): ChatItem {
    this.counter += 1;
    return { id: `${at}-${this.counter}`, identity, name, text, at, mine, kind };
  }
}

export function appendCapped(list: ChatItem[], item: ChatItem): ChatItem[] {
  const next = [...list, item];
  return next.length > MAX_ITEMS ? next.slice(next.length - MAX_ITEMS) : next;
}
