import { z } from 'zod';
import { identitySchema } from './rooms';

// The shared package has no DOM or Node typings; these two exist in every runtime that uses it.
declare const TextEncoder: new () => { encode(input: string): Uint8Array };
declare const TextDecoder: new (
  label: string,
  options: { fatal: boolean },
) => { decode(input: Uint8Array): string };

/** LiveKit data topic of in-call chat (ADR-0015). The version is part of the name. */
export const CHAT_TOPIC = 'hb.chat.v1';
/**
 * A packet larger than this is dropped before it is decoded: room for CHAT_MAX_TEXT characters of 3
 * bytes each. Versions up to 1.7.2 dropped packets over 2048 bytes and texts over 500 characters.
 */
export const CHAT_MAX_BYTES = 8192;
/** The same as a stored message (DM_TEXT_MAX), so a pasted answer fits in either chat. */
export const CHAT_MAX_TEXT = 2000;

// Written as numeric code point ranges (not a regex literal) so no invisible character is ever
// stored in this file: U+2028 and U+2029 would even end a regex literal.
const UNWANTED_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0000, 0x001f], // C0 controls
  [0x007f, 0x009f], // DEL and C1 controls
  [0x00ad, 0x00ad], // soft hyphen
  [0x061c, 0x061c], // Arabic letter mark
  [0x180e, 0x180e], // Mongolian vowel separator
  [0x200b, 0x200d], // zero-width space, non-joiner, joiner
  [0x200e, 0x200f], // LRM, RLM
  [0x2028, 0x2029], // line and paragraph separators
  [0x202a, 0x202e], // embeddings and overrides
  [0x2060, 0x2064], // word joiner and invisible operators
  [0x2066, 0x2069], // isolates
  [0xfeff, 0xfeff], // byte order mark
];

function isUnwanted(codePoint: number): boolean {
  return UNWANTED_RANGES.some(([from, to]) => codePoint >= from && codePoint <= to);
}

/** Removes control and bidi characters, then trims. */
export function cleanChatText(text: string): string {
  let out = '';
  for (const char of text) {
    if (!isUnwanted(char.codePointAt(0) ?? 0)) out += char;
  }
  return out.trim();
}

/**
 * Like cleanChatText but keeps line breaks and tabs, for messages and subtitle lines: CRLF
 * becomes LF, other unwanted characters go, three or more line breaks become two, then trims.
 */
export function cleanMultilineText(text: string): string {
  let out = '';
  for (const char of text.replace(/\r\n?/g, '\n')) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 10 || code === 9 || !isUnwanted(code)) out += char;
  }
  // Per-line trim keeps this linear (a regex over a long run of spaces can backtrack badly).
  return out
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** What travels: only a version and the text. The sender comes from LiveKit, never from here. */
export const chatMessageSchema = z.strictObject({
  v: z.literal(1),
  text: z.string().transform(cleanMultilineText).pipe(z.string().min(1).max(CHAT_MAX_TEXT)),
});

/** The bytes to send for a message, or null when the text is empty or too long once cleaned. */
export function encodeChatMessage(text: string): Uint8Array | null {
  const parsed = chatMessageSchema.safeParse({ v: 1, text });
  if (!parsed.success) return null;
  return new TextEncoder().encode(JSON.stringify(parsed.data));
}

/** The cleaned text of a received packet, or null when it must be dropped. */
export function decodeChatMessage(bytes: Uint8Array): string | null {
  if (bytes.byteLength > CHAT_MAX_BYTES) return null; // before decoding
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  const parsed = chatMessageSchema.safeParse(value);
  return parsed.success ? parsed.data.text : null;
}

/** Version 2 adds a client id so the stored copy of a message can be matched to the live one. */
export const chatMessageV2Schema = z.strictObject({
  v: z.literal(2),
  text: z.string().transform(cleanMultilineText).pipe(z.string().min(1).max(CHAT_MAX_TEXT)),
  cid: z.string().uuid(),
});

export function encodeChatMessageV2(text: string, cid: string): Uint8Array | null {
  const parsed = chatMessageV2Schema.safeParse({ v: 2, text, cid });
  if (!parsed.success) return null;
  return new TextEncoder().encode(JSON.stringify(parsed.data));
}

/** Accepts v1 (cid null) and v2 packets; null when it must be dropped. */
export function decodeChatPacket(bytes: Uint8Array): { text: string; cid: string | null } | null {
  if (bytes.byteLength > CHAT_MAX_BYTES) return null;
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  const v2 = chatMessageV2Schema.safeParse(value);
  if (v2.success) return { text: v2.data.text, cid: v2.data.cid };
  const v1 = chatMessageSchema.safeParse(value);
  return v1.success ? { text: v1.data.text, cid: null } : null;
}

export const MEETING_NAME_MAX = 64;

/**
 * Room metadata, written only by the API (tokens give nobody room-admin rights): who started the
 * meeting and when (epoch milliseconds, both or neither), whether the owner closed the chat, and
 * the owner's identity (so receivers can tell the owner's messages while the chat is closed).
 * Clients validate it; the name is cleaned like chat text.
 */
export const meetingMetadataSchema = z
  .strictObject({
    startedBy: z
      .string()
      .transform(cleanChatText)
      .pipe(z.string().min(1).max(MEETING_NAME_MAX))
      .optional(),
    startedAt: z.number().int().positive().max(8_640_000_000_000_000).optional(),
    chatClosed: z.boolean().optional(),
    ownerIdentity: identitySchema.optional(),
  })
  .refine((m) => (m.startedBy === undefined) === (m.startedAt === undefined), {
    message: 'startedBy and startedAt go together',
  });
export type MeetingMetadata = z.infer<typeof meetingMetadataSchema>;

/** Reads room metadata from the server; anything else (empty, other JSON, hostile) gives null. */
export function parseMeetingMetadata(raw: string | undefined | null): MeetingMetadata | null {
  if (!raw || raw.length > 1024) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = meetingMetadataSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Cuts to at most `max` UTF-16 units (what the schema counts) without splitting a character. */
function cutUtf16(text: string, max: number): string {
  let out = '';
  for (const char of text) {
    if (out.length + char.length > max) break;
    out += char;
  }
  return out;
}

/**
 * Merges a change into the existing metadata text, keeping every other field (a writer of one
 * field never clobbers another). `chatClosed: false` removes the flag. The name is cut to the
 * limit. Null when the result would not be valid. Existing text that is not valid is replaced.
 */
export function mergeMeetingMetadata(
  existing: string | undefined | null,
  patch: Partial<MeetingMetadata>,
): string | null {
  const merged: Record<string, unknown> = { ...(parseMeetingMetadata(existing) ?? {}) };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) merged[key] = value;
  }
  if (typeof merged['startedBy'] === 'string') {
    merged['startedBy'] = cutUtf16(cleanChatText(merged['startedBy']), MEETING_NAME_MAX).trim();
  }
  if (merged['chatClosed'] === false) delete merged['chatClosed'];
  const parsed = meetingMetadataSchema.safeParse(merged);
  return parsed.success ? JSON.stringify(parsed.data) : null;
}

/** The JSON for a new meeting start; null when the name or time is not usable. */
export function encodeMeetingMetadata(startedBy: string, startedAt: number): string | null {
  return mergeMeetingMetadata('', { startedBy, startedAt });
}
