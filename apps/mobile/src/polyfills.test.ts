import { describe, expect, it } from 'vitest';
import { decodeUtf8 } from './polyfills';

describe('decodeUtf8', () => {
  it('matches the platform decoder for valid text', () => {
    const text = 'héllo ✓ 😀 हिन्दी';
    const bytes = new TextEncoder().encode(text);
    expect(decodeUtf8(bytes, true)).toBe(text);
  });
  it('throws on bad bytes when fatal and replaces otherwise', () => {
    const bad = new Uint8Array([0x61, 0xff, 0x62]);
    expect(() => decodeUtf8(bad, true)).toThrow();
    expect(decodeUtf8(bad, false)).toBe('a\uFFFDb');
    expect(() => decodeUtf8(new Uint8Array([0xe2, 0x82]), true)).toThrow();
    expect(() => decodeUtf8(new Uint8Array([0xc0, 0x80]), true)).toThrow();
  });
});
