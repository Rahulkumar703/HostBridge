import { z } from 'zod';

// The shared package has no DOM or Node typings, so the encoder is declared like in chat.ts.
declare const TextEncoder: new () => { encode(input: string): Uint8Array };
declare const TextDecoder: new (
  label: string,
  options: { fatal: boolean },
) => { decode(input: Uint8Array): string };

/** LiveKit data topic of the "subtitles on or off" notice. Sent like chat, same grant. */
export const SUBTITLE_NOTICE_TOPIC = 'hb.subtitles.v1';
/** A packet larger than this is dropped before it is decoded (the real message is ~35 bytes). */
export const SUBTITLE_NOTICE_MAX_BYTES = 128;

/** What travels: only the flag. The person is always the sender LiveKit reports, never a field. */
export const subtitleNoticeSchema = z.strictObject({
  type: z.literal('subtitles'),
  on: z.boolean(),
});

export function encodeSubtitleNotice(on: boolean): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ type: 'subtitles', on }));
}

/** The flag of a received packet, or null when it must be dropped. */
export function decodeSubtitleNotice(bytes: Uint8Array): boolean | null {
  if (bytes.byteLength > SUBTITLE_NOTICE_MAX_BYTES) return null; // before decoding
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  const parsed = subtitleNoticeSchema.safeParse(value);
  return parsed.success ? parsed.data.on : null;
}
