import { describe, expect, it } from 'vitest';
import { decodeSubtitleNotice, encodeSubtitleNotice } from './subtitleNotice';

declare const TextEncoder: new () => { encode(input: string): Uint8Array };

const bytes = (text: string) => new TextEncoder().encode(text);

describe('subtitle notice', () => {
  it('round-trips on and off', () => {
    expect(decodeSubtitleNotice(encodeSubtitleNotice(true))).toBe(true);
    expect(decodeSubtitleNotice(encodeSubtitleNotice(false))).toBe(false);
  });

  it('drops extra fields (no name can travel), wrong types, bad JSON and oversize packets', () => {
    expect(decodeSubtitleNotice(bytes('{"type":"subtitles","on":true,"name":"Eve"}'))).toBeNull();
    expect(decodeSubtitleNotice(bytes('{"type":"subtitles","on":"yes"}'))).toBeNull();
    expect(decodeSubtitleNotice(bytes('{"type":"chat","on":true}'))).toBeNull();
    expect(decodeSubtitleNotice(bytes('not json'))).toBeNull();
    expect(
      decodeSubtitleNotice(bytes(`{"type":"subtitles","on":true,"x":"${'a'.repeat(200)}"}`)),
    ).toBeNull();
  });
});
