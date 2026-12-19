import { z } from 'zod';
import { subtitleCardSchema, type SubtitleCard } from './messaging';

declare const TextEncoder: new () => { encode(input: string): Uint8Array };
declare const TextDecoder: new (
  label: string,
  options: { fatal: boolean },
) => { decode(input: Uint8Array): string };

/** LiveKit data topic of live subtitle cards (ADR-0030). The version is part of the name. */
export const SUBTITLE_TOPIC = 'hb.subtitlecard.v1';
/** Within LiveKit's reliable data message limit (15 KiB). Larger packets are never sent or decoded. */
export const SUBTITLE_PACKET_MAX_BYTES = 15 * 1024;

/** What travels: a version, the client id (same as the stored copy) and the card. */
export const subtitlePacketSchema = z.strictObject({
  v: z.literal(1),
  cid: z.string().uuid(),
  card: subtitleCardSchema,
});

/** The bytes to publish, or null when the card is invalid or too large for one packet. */
export function encodeSubtitlePacket(card: SubtitleCard, cid: string): Uint8Array | null {
  const parsed = subtitlePacketSchema.safeParse({ v: 1, cid, card });
  if (!parsed.success) return null;
  const bytes = new TextEncoder().encode(JSON.stringify(parsed.data));
  return bytes.byteLength > SUBTITLE_PACKET_MAX_BYTES ? null : bytes;
}

/** The card and client id of a received packet, or null when it must be dropped. */
export function decodeSubtitlePacket(
  bytes: Uint8Array,
): { card: SubtitleCard; cid: string } | null {
  if (bytes.byteLength > SUBTITLE_PACKET_MAX_BYTES) return null; // before decoding
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  const parsed = subtitlePacketSchema.safeParse(value);
  return parsed.success ? { card: parsed.data.card, cid: parsed.data.cid } : null;
}
