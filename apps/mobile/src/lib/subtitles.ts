import {
  decodeSubtitlePacket,
  type MeetingMetadata,
  type SubtitleCard,
  type SubtitleLine,
} from '@hostbridge/shared';
import type { ChatItem } from './chat';

/** Offset of a line from the first line of the card: m:ss, or h:mm:ss from one hour on. */
export function formatAtMs(atMs: number): string {
  const total = Math.max(0, Math.floor(atMs / 1000));
  const s = String(total % 60).padStart(2, '0');
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Header text of a card: "Subtitles · N lines · 14:05" (the title leads when there is one). */
export function subtitleHeader(card: SubtitleCard, time: string): string {
  const n = card.lines.length;
  return `${card.title ?? 'Subtitles'} · ${n} ${n === 1 ? 'line' : 'lines'} · ${time}`;
}

/** All text of a card for the clipboard, one line per row: "[m:ss] Speaker: text". */
export function subtitleCopyText(card: SubtitleCard): string {
  return card.lines.map((l) => `[${formatAtMs(l.atMs)}] ${l.speaker}: ${l.text}`).join('\n');
}

export function sourceLabel(source: SubtitleLine['source']): string {
  return source === 'screen' ? 'Screen audio' : source === 'microphone' ? 'Microphone' : 'Speaker';
}

/** Conversation-list preview of a stored message of kind subtitle (the server sends the text). */
export function subtitlePreviewText(text: string | null, card: SubtitleCard | null | undefined) {
  if (text) return text;
  const n = card?.lines.length ?? 0;
  return `Subtitles (${n} ${n === 1 ? 'line' : 'lines'})`;
}

const WINDOW_MS = 5000;
const MAX_PER_WINDOW = 5;

/**
 * Receive rules of ADR-0030 (same as chat, ADR-0015): the sender is what LiveKit reports, own
 * echoes are ignored, a closed chat accepts only the owner, the packet is validated, and at most
 * 5 cards per sender per 5 seconds pass.
 */
export class SubtitleInbox {
  private recent = new Map<string, number[]>();
  private counter = 0;

  accept(
    payload: Uint8Array,
    sender: { identity: string; name: string } | undefined,
    selfIdentity: string,
    meta: Pick<MeetingMetadata, 'chatClosed' | 'ownerIdentity'> | null,
    now: number,
  ): ChatItem | null {
    if (!sender?.identity || sender.identity === selfIdentity) return null;
    if (meta?.chatClosed && sender.identity !== meta.ownerIdentity) return null;
    const packet = decodeSubtitlePacket(payload);
    if (packet === null) return null;
    const times = (this.recent.get(sender.identity) ?? []).filter((t) => now - t < WINDOW_MS);
    if (times.length >= MAX_PER_WINDOW) return null;
    times.push(now);
    this.recent.set(sender.identity, times);
    this.counter += 1;
    return {
      id: `sub-${now}-${this.counter}`,
      identity: sender.identity,
      name: sender.name || 'Guest',
      text: `Subtitles (${packet.card.lines.length} lines)`,
      at: now,
      mine: false,
      kind: 'subtitle',
      clientId: packet.cid,
      subtitle: packet.card,
    };
  }
}
