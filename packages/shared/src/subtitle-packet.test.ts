import { describe, expect, it } from 'vitest';
import {
  SUBTITLE_LINES_MAX,
  sendRoomSubtitlesRequestSchema,
  subtitleCardSchema,
  subtitlePreview,
  type SubtitleLine,
} from './messaging';
import {
  SUBTITLE_PACKET_MAX_BYTES,
  decodeSubtitlePacket,
  encodeSubtitlePacket,
} from './subtitle-packet';

declare const TextEncoder: new () => { encode(input: string): Uint8Array };

const line = (text = 'hello', speaker = 'Ann'): SubtitleLine => ({
  speaker,
  source: 'microphone',
  text,
  atMs: 0,
});
const card = (lines: unknown[] = [line()]) => ({ lines, startedAt: '2026-12-19T10:00:00.000Z' });
const cid = '3f2b8a52-4d7a-4a52-9c1e-0a1b2c3d4e5f';

describe('subtitle card', () => {
  it('accepts a card and cleans text', () => {
    const parsed = subtitleCardSchema.parse(card([line('  hi\u202e there ')]));
    expect(parsed.lines[0]?.text).toBe('hi there');
    expect(subtitleCardSchema.safeParse({ ...card(), title: 'Standup' }).success).toBe(true);
    expect(subtitleCardSchema.safeParse(card([{ ...line(), source: null }])).success).toBe(true);
  });
  it('enforces limits', () => {
    expect(subtitleCardSchema.safeParse(card([])).success).toBe(false);
    expect(
      subtitleCardSchema.safeParse(card(Array(SUBTITLE_LINES_MAX + 1).fill(line()))).success,
    ).toBe(false);
    expect(subtitleCardSchema.safeParse(card(Array(SUBTITLE_LINES_MAX).fill(line()))).success).toBe(
      true,
    );
    expect(subtitleCardSchema.safeParse(card([line('a'.repeat(4001))])).success).toBe(false);
    expect(subtitleCardSchema.safeParse(card([line('a', 'b'.repeat(41))])).success).toBe(false);
    expect(subtitleCardSchema.safeParse({ ...card(), title: 'x'.repeat(61) }).success).toBe(false);
    expect(subtitleCardSchema.safeParse(card([{ ...line(), source: 'tv' }])).success).toBe(false);
    // 3 lines x 4000 chars = 12000 > 8000 total
    expect(subtitleCardSchema.safeParse(card(Array(3).fill(line('a'.repeat(4000))))).success).toBe(
      false,
    );
    expect(subtitleCardSchema.safeParse({ ...card(), extra: 1 }).success).toBe(false);
  });
  it('request needs a uuid client id', () => {
    expect(sendRoomSubtitlesRequestSchema.safeParse({ clientId: cid, card: card() }).success).toBe(
      true,
    );
    expect(sendRoomSubtitlesRequestSchema.safeParse({ clientId: 'x', card: card() }).success).toBe(
      false,
    );
  });
  it('previews', () => {
    expect(subtitlePreview(3)).toBe('Subtitles (3 lines)');
  });
});

describe('subtitle packet', () => {
  it('round-trips', () => {
    const bytes = encodeSubtitlePacket(subtitleCardSchema.parse(card()), cid);
    expect(bytes).not.toBeNull();
    const out = decodeSubtitlePacket(bytes as Uint8Array);
    expect(out?.cid).toBe(cid);
    expect(out?.card.lines[0]?.text).toBe('hello');
  });
  it('drops bad input', () => {
    expect(decodeSubtitlePacket(new TextEncoder().encode('nope'))).toBeNull();
    expect(
      decodeSubtitlePacket(new TextEncoder().encode(JSON.stringify({ v: 1, cid, card: card([]) }))),
    ).toBeNull();
    expect(
      decodeSubtitlePacket(new TextEncoder().encode(JSON.stringify({ v: 2, cid, card: card() }))),
    ).toBeNull();
    expect(decodeSubtitlePacket(new Uint8Array(SUBTITLE_PACKET_MAX_BYTES + 1))).toBeNull();
  });
});
