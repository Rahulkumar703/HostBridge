import { describe, expect, it } from 'vitest';
import {
  decodeSubtitleNotice,
  decodeSubtitleNoticeFull,
  encodeSubtitleNotice,
} from './subtitleNotice';

declare const TextEncoder: new () => { encode(input: string): Uint8Array };

const bytes = (text: string) => new TextEncoder().encode(text);

describe('subtitle notice', () => {
  it('round-trips on and off', () => {
    expect(decodeSubtitleNotice(encodeSubtitleNotice(true))).toBe(true);
    expect(decodeSubtitleNotice(encodeSubtitleNotice(false))).toBe(false);
  });

  it('still reads the answers flag of older versions, only when subtitles are on', () => {
    expect(
      decodeSubtitleNoticeFull(bytes('{"type":"subtitles","on":true,"answers":true}')),
    ).toEqual({ on: true, answers: true, history: false });
    expect(
      decodeSubtitleNoticeFull(bytes('{"type":"subtitles","on":false,"answers":true}')),
    ).toEqual({ on: false, answers: false, history: false });
    expect(encodeSubtitleNotice(true)).toEqual(bytes('{"type":"subtitles","on":true}'));
  });

  it('carries the history flag only when on, and old packets have none', () => {
    expect(decodeSubtitleNoticeFull(encodeSubtitleNotice(true, true))).toEqual({
      on: true,
      answers: false,
      history: true,
    });
    expect(decodeSubtitleNoticeFull(encodeSubtitleNotice(false, true))?.history).toBe(false);
    expect(encodeSubtitleNotice(true, true)).toEqual(
      bytes('{"type":"subtitles","on":true,"history":true}'),
    );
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
